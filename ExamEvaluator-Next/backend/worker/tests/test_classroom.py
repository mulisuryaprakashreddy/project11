import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from fastapi import HTTPException
import server


class ClassroomTests(unittest.TestCase):
    def test_totals_distinguish_zero_and_unmarked(self):
        rows=[dict(score=0,maximum=1),dict(score=None,maximum=3)]
        self.assertEqual(server.totals(rows),dict(earned=0,marked=1,count=2,maximum=4,recheck=False))
        rows.append(dict(score=1.25,maximum=None,recheck=True))
        result=server.totals(rows)
        self.assertIsNone(result['maximum'])
        self.assertTrue(result['recheck'])
        self.assertEqual(result['earned'],1.25)

    def test_student_link_and_duplicate_roll_are_exam_specific(self):
        with TemporaryDirectory() as folder, patch.object(server,'DATA',Path(folder)):
            base=Path(folder)/('a'*16)
            other=Path(folder)/('b'*16)
            opts=dict(name='Geography',subject='general',question_count=5,
                      classroom=dict(institution='School',className='10',section='A'))
            for root in (base,other):
                root.mkdir()
                server.write(root/'options.json',opts)
            student=dict(classroom=dict(student='River',roll='A007'))
            linked=server.student_options(base,student)
            self.assertEqual(linked['classroom']['section'],'A')
            self.assertEqual(linked['question_count'],5)
            child=Path(folder)/('c'*16)
            child.mkdir()
            server.write(child/'options.json',linked)
            server.write(child/'state.json',dict(rows=[dict(score=2,maximum=3)]))
            self.assertEqual(server.students(base.name)[0]['totals']['earned'],2)
            self.assertEqual(server.students(other.name),[])
            student['classroom']['roll']='a007'
            with self.assertRaises(HTTPException) as taken:
                server.student_options(base,student)
            self.assertEqual(taken.exception.status_code,409)
            self.assertEqual(server.student_options(other,student)['exam_id'],other.name)
            with self.assertRaises(HTTPException):
                server.remove(base.name)
            self.assertTrue(base.exists())

    def test_missing_student_identity(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)
            server.write(path/'options.json',dict(name='Exam'))
            for student,roll in [('', 'A1'),('A','')]:
                with self.assertRaises(HTTPException):
                    server.student_options(path,dict(classroom=dict(student=student,roll=roll)))

    def test_class_csv_isolated_and_separates_ai_and_teacher_marks(self):
        import csv
        import io
        with TemporaryDirectory() as folder, patch.object(server, 'DATA', Path(folder)):
            parent=Path(folder)/('a'*16)
            parent.mkdir()
            server.write(parent/'options.json',dict(name='Math'))
            server.write(parent/'state.json',dict(pages={'s':[]},rows=[dict(label='1')]))
            for i, roll in enumerate(['01','02','03']):
                child=Path(folder)/(str(i)*16)
                child.mkdir()
                info=dict(student='=name',roll=roll)
                server.write(child/'options.json',dict(name='Student',classroom=info,
                    exam_id=parent.name if i<2 else 'f'*16))
                row=dict(id='q',label='1',score=0 if i==0 else None,comment='line 1, line 2',maximum=5)
                state=dict(rows=[row],regions=[])
                server.write(child/'state.json',state)
                server.write(child/'advice.json',{'q':dict(score=0 if i==0 else None,
                    signature=server.signature(state,'q'))})

            def export():
                data=server.class_marks(parent.name).body.decode('utf-8-sig')
                return list(csv.DictReader(io.StringIO(data)))
            first, second=export()
            self.assertEqual([first['Roll number'],second['Roll number']],['01','02'])
            self.assertEqual(first['Student'],"'=name")
            self.assertEqual(first['Q1 remarks'],'line 1, line 2')
            self.assertEqual(first['Q1 AI suggested'],'0')
            self.assertEqual(first['Awarded total'],'0')
            self.assertEqual(second['Awarded total'],'')
            self.assertEqual(second['Q1 AI suggested'],'Teacher review')
            server.write(Path(folder)/('0'*16)/'advice.json',{'q':dict(signature='expired',score=4)})
            self.assertEqual(export()[0]['Q1 AI suggested'],'')
