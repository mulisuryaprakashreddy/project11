"""The rules of extract.py that need no model.

    python -m pytest test_extract.py      or, without pytest:      python test_extract.py
"""
import extract


def test_words_are_not_a_formula():
    for text in ('True', '19.True', '\\[19.True\\]', '\\[ True \\]','C_{Nample}:family', 'Family \\& School', 'like Caste.'):
        assert extract.wordlike(text), text


def test_formulas_stay_formulas():
    for text in ('\\frac{x+1}{5}- \\frac{x-1}{7}=2', '=108 \\div 3+1', '\\lim_{x \\rightarrow \\pm \\infty}P( \\frac{e^{ikx}}{k})',
                 'NaOH+HCl \\rightarrow NaCl+H_{2}O', 'CaCO_{3}', '\\sin^{2}x+ \\cos^{2}x=1', '\\mathrm{cosec}^{2}x=1+ \\cot^{2}x',
                 'EH= \\frac{2}{3}EO', 'a+b= \\pm \\sqrt{2}', 'F=ma', 'X \\times X', '( \\int e^{f})', 'x', ''):
        assert not extract.wordlike(text), text


def test_relation_marks_a_line_of_working():
    assert extract.RELATION_RE.search('=108 \\div 3+1')
    assert extract.RELATION_RE.search('x \\leq 5')
    assert extract.RELATION_RE.search('\\Rightarrow x')
    assert not extract.RELATION_RE.search('x \\rightarrow \\pm \\infty')      # the arrow of a limit
    assert not extract.RELATION_RE.search('\\left( \\frac{1}{2} \\right)')


def test_box_of_an_answer_picture_on_its_page():
    # an answer of two pieces: 100 px high on page 1 at (50, 900), then 200 px high on page 2 at (40, 60)
    pieces = [{'page': 1, 'x': 50, 'y': 900, 'w': 600, 'h': 100, 'top': 0, 'pw': 1000, 'ph': 2000},
              {'page': 2, 'x': 40, 'y': 60, 'w': 600, 'h': 200, 'top': 110, 'pw': 1000, 'ph': 2000}]
    assert extract.to_page([10, 20, 110, 60], pieces) == (1, [0.06, 0.46, 0.1, 0.02])
    assert extract.to_page([0, 130, 100, 170], pieces) == (2, [0.04, 0.04, 0.1, 0.02])


if __name__ == "__main__":
    for name, test in sorted(globals().items()):
        if name.startswith("test_"):
            test()
            print("ok  ", name)
