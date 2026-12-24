import csv
import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

import server
import teacher


class TeacherDemo(unittest.TestCase):
    def test_teacher_session_can_be_revoked(self):
        request = Request({"type":"http","headers":[]})
        self.assertFalse(teacher.authorized(request))
        with TemporaryDirectory() as tmp, patch.object(teacher,'FILE',Path(tmp)/'credential'), \
                patch.object(teacher,'sessions',{}), patch.object(teacher,'attempts',[]):
            salt=b'local-unit-tests'
            teacher.FILE.write_bytes(salt.hex().encode()+b"\n"+teacher.derive('test',salt))
            with self.assertRaises(HTTPException):
                teacher.login(dict(username='teacher',password='wrong'),request)
            reply=teacher.login(dict(username='teacher',password='test'),request)
            cookie=reply.headers['set-cookie'].split(';')[0].encode()
            signed=Request({"type":"http","headers":[(b'cookie',cookie)]})
            self.assertTrue(teacher.authorized(signed))
            teacher.logout(signed)
            self.assertFalse(teacher.authorized(signed))

    def test_csv_keeps_teacher_in_control(self):
        with TemporaryDirectory() as tmp, patch.object(server,'DATA',Path(tmp)):
            jobid='a'*16
            folder=Path(tmp)/jobid
            folder.mkdir()
            row=dict(id='1',label='5',score=None,maximum=3.0,comment='',recheck=False)
            crop=dict(role='s',page=1,rect=[0,0,1.0,1.0],row='1',checked=False,review=[])
            data=dict(rows=[row],regions=[crop],pages={'s':[{}]})
            server.write(folder/'options.json',dict(classroom=dict(section='A')))
            stamp=server.signature(data,'1')
            server.write(folder/'advice.json',{'1':dict(signature=stamp,score=2,reason='=test')})
            def exported():
                server.write(folder/'state.json',data)
                return next(csv.DictReader(io.StringIO(server.marks(jobid).body.decode('utf-8-sig'))))
            self.assertEqual(exported()['Awarded'],'')
            row.update(score=1,maximum=3)
            crop['rect']=[0,0,1,1]
            out=exported()
            self.assertEqual((out['Awarded'],out['AI suggested'],out['Section']),('1','2','A'))
            self.assertEqual(out['AI reason'],"'=test")
            crop['rect'][0]=.2
            self.assertEqual(exported()['AI suggested'],'')
