"""Reading a scanned paper: what each page shows is kept, the script is noted, and oversized files are refused."""
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

import ingest

ENGLISH = 'General instructions: answer all the questions in this paper neatly'
HINDI = 'सभी प्रश्नों के उत्तर दीजिए और साफ़ लिखिए'
BLANK, ENGLISH_PAGE, HINDI_PAGE = 255, 200, 100


def fake_read_printed(image, report=lambda done, total: None):
    """Stands in for the detector and PaddleOCR-VL: what it "reads" is decided by the grey level of the page."""
    level = int(image[image.shape[0] // 2, image.shape[1] // 2, 0])
    box = [50.0, 50.0, 600.0, 90.0]
    if level == BLANK:
        return [], image
    return [{'box': box, 'text': ENGLISH if level == ENGLISH_PAGE else HINDI, 'score': 0.97}], image


def scanned_pdf(folder, levels):
    import pymupdf
    doc = pymupdf.open()
    for level in levels:
        page = doc.new_page()
        pix = pymupdf.Pixmap(pymupdf.csRGB, (0, 0, 60, 80), False)
        pix.set_rect(pix.irect, (level, level, level))
        page.insert_image(page.rect, pixmap=pix)
    path = Path(folder) / 'paper.pdf'
    doc.save(str(path))
    doc.close()
    return path


class ScannedPages(unittest.TestCase):
    """Scanned pages are read by one model in every script; the document is filed under the Indian script it shows."""
    def read(self, levels):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(ingest, 'read_printed', side_effect=fake_read_printed):
            return ingest.ingest_pages(scanned_pdf(folder, levels), Path(folder) / 'out', 'Question paper', lambda f, s: None)

    def text(self, doc, page):
        return ' '.join(l['text'] for l in doc['pages'][page - 1]['lines'])

    def test_every_page_keeps_what_was_read_on_it(self):
        doc = self.read([ENGLISH_PAGE, HINDI_PAGE, BLANK])
        self.assertEqual([self.text(doc, n) for n in (1, 2, 3)], [ENGLISH, HINDI, ''])
        self.assertEqual(doc['method'], 'ocr')

    def test_a_hindi_paper_is_filed_as_hindi_whatever_page_comes_first(self):
        for levels in ([BLANK, HINDI_PAGE], [ENGLISH_PAGE, HINDI_PAGE], [HINDI_PAGE, ENGLISH_PAGE, HINDI_PAGE]):
            self.assertEqual(self.read(levels)['script'], 'devanagari', levels)

    def test_an_english_paper_is_filed_as_latin(self):
        self.assertEqual(self.read([ENGLISH_PAGE, ENGLISH_PAGE])['script'], 'latin')

    def test_a_blank_page_is_told_to_the_teacher(self):
        doc = self.read([ENGLISH_PAGE, BLANK])
        self.assertTrue(any('page 2: no readable text' in w for w in doc['warnings']), doc['warnings'])


class Oversized(unittest.TestCase):
    def test_a_page_with_an_oversized_picture_is_refused_before_it_is_drawn(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(ingest, 'MAX_PIXELS', 1000):
            path = scanned_pdf(folder, [ENGLISH_PAGE])
            with mock.patch('pymupdf.Page.get_pixmap', side_effect=AssertionError('the page was drawn')):
                with self.assertRaisesRegex(ValueError, r'too large \(60 x 80 pixels\)'):
                    ingest.ingest_pages(path, Path(folder) / 'out', 'Question paper', lambda f, s: None)

    def test_an_oversized_image_file_is_refused(self):
        import pymupdf
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(ingest, 'MAX_PIXELS', 1000):
            path = Path(folder) / 'page.png'
            pymupdf.Pixmap(pymupdf.csRGB, (0, 0, 60, 80), False).save(str(path))
            with self.assertRaisesRegex(ValueError, 'too large'):
                ingest.ingest_pages(path, Path(folder) / 'out', 'Question paper', lambda f, s: None)

    def word_file(self, folder):
        import docx
        import pymupdf
        picture = Path(folder) / 'picture.png'
        pymupdf.Pixmap(pymupdf.csRGB, (0, 0, 60, 80), False).save(str(picture))
        document = docx.Document()
        document.add_paragraph('1. Name the parts shown in the picture.')
        document.add_picture(str(picture))
        path = Path(folder) / 'paper.docx'
        document.save(str(path))
        return path

    def test_a_word_file_keeps_its_pictures(self):
        with tempfile.TemporaryDirectory() as folder:
            doc = ingest.ingest_docx(self.word_file(folder), Path(folder) / 'out', 'Question paper')
            self.assertEqual(len(doc['pages'][0]['images']), 1)
            self.assertEqual(doc['warnings'], [])

    def test_an_oversized_picture_in_a_word_file_is_left_out_with_a_warning(self):
        with tempfile.TemporaryDirectory() as folder:
            path = self.word_file(folder)
            with mock.patch.object(ingest, 'MAX_PIXELS', 1000), mock.patch('pymupdf.Pixmap', side_effect=AssertionError('the picture was unpacked')):
                doc = ingest.ingest_docx(path, Path(folder) / 'out', 'Question paper')
            self.assertEqual(doc['pages'][0]['images'], [])
            self.assertEqual(doc['warnings'], ['Question paper: a picture is too large and was left out. Add it by hand.'])
            self.assertEqual(doc['pages'][0]['lines'][0]['text'], '1. Name the parts shown in the picture.')

    def test_a_word_file_that_unpacks_too_large_is_refused_unopened(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'bomb.docx'
            with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as archive:
                archive.writestr('word/document.xml', b'0' * 200_000)
            self.assertLess(path.stat().st_size, 2000)
            with mock.patch.object(ingest, 'MAX_DOCX_BYTES', 100_000), mock.patch('docx.Document', side_effect=AssertionError('opened')):
                with self.assertRaisesRegex(ValueError, 'too large'):
                    ingest.ingest_docx(path, Path(folder) / 'out', 'Question paper')


if __name__ == '__main__':
    unittest.main()
