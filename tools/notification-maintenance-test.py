import importlib.util
import pathlib
import unittest
import json

spec=importlib.util.spec_from_file_location("maint",pathlib.Path(__file__).with_name("notification-maintenance.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
KEY="c"*64
REQ="a"*32

class Fixture:
    def __init__(self):
        self.now=1000000
        self.paused=False
        self.active=True
        self.calls=[]
        self.records=[]
        self.bad=None
        self.nonce=0
        self.expiry=self.now+300000
        def nonce():
            self.nonce+=1
            return f"{self.nonce:032x}"
        self.controller=m.Controller(KEY,self.transport,clock=lambda:self.now,nonce=nonce)
    def transport(self,r):
        self.calls.append(r["command"]["action"])
        c=r["command"]
        assert r["signature"]==m.mac(KEY,[m.PROTOCOL,m.ENV,r["timestamp"],r["nonce"],c["action"],c.get("id",""),c.get("expires","")])
        if c["action"]=="pause":self.paused=True
        if c["action"]=="resume":
            assert self.paused and not self.active
            self.paused=False
        state={"state":("DRAINING" if self.active else "PAUSED") if self.paused else ("RUNNING_ACTIVE" if self.active else "RUNNING_IDLE"),
               "request":REQ if self.paused else None,"expires":self.expiry if self.paused else None,"expired":False,
               "active":{"id":"b"*32,"since":self.now-1,"stale":False} if self.active else None,
               "quiescent":self.paused and not self.active}
        payload=json.dumps(state,separators=(",",":"))
        result={"ok":True,"environment":m.ENV,"protocol":m.PROTOCOL,"nonce":r["nonce"],"payload":payload,
                "signature":m.mac(KEY,[m.PROTOCOL,m.ENV,r["nonce"],r["timestamp"],payload])}
        if self.bad==c["action"]:result["signature"]="0"*64
        return result
    def sleep(self,n):self.now+=n*1000;self.active=False
    def record(self,p):self.records.append(p);return True
    def run(self,**kwargs):
        opts=dict(verify_baseline=lambda:True,publish=lambda gate:gate(),verify_release=lambda:True,checkpoint=self.record,sleep=self.sleep,clock=lambda:self.now)
        opts.update(kwargs)
        return m.guarded_release(self.controller,REQ,self.expiry,**opts)

class Tests(unittest.TestCase):
    def test_complete(self):
        f=Fixture();s=f.run()
        self.assertEqual(s["state"],"RUNNING_IDLE")
        self.assertEqual(f.records,["pause_attempt","paused_verified","publication_attempt","publication_verified","resume_attempt","resumed_verified"])
        self.assertEqual(f.calls.count("pause"),1);self.assertEqual(f.calls.count("resume"),1)
    def test_publication_failure_no_resume(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"publication_unverified"):f.run(publish=lambda _:False)
        self.assertTrue(f.paused);self.assertNotIn("resume",f.calls)
    def test_readback_failure_no_resume(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"readback"):f.run(verify_release=lambda:False)
        self.assertTrue(f.paused);self.assertNotIn("resume",f.calls)
    def test_unsigned_pause_response_no_publish(self):
        f=Fixture();f.bad="pause"
        with self.assertRaisesRegex(ValueError,"signature"):f.run(publish=lambda _:self.fail())
        self.assertTrue(f.paused);self.assertNotIn("publication_attempt",f.records)
    def test_failed_checkpoint_no_mutation(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"checkpoint"):f.run(checkpoint=lambda _:False)
        self.assertNotIn("pause",f.calls)
    def test_drain_timeout(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"drain_timeout"):f.run(sleep=lambda _:None,polls=2)
        self.assertTrue(f.paused);self.assertNotIn("resume",f.calls)
    def test_uncertain_resume_not_retried(self):
        f=Fixture();f.bad="resume"
        with self.assertRaisesRegex(ValueError,"signature"):f.run()
        self.assertEqual(f.calls.count("resume"),1);self.assertNotIn("resumed_verified",f.records)
    def test_expired_before_publication(self):
        f=Fixture()
        def expire(_):f.now=f.expiry;f.active=False
        with self.assertRaisesRegex(ValueError,"window_unconfirmed"):f.run(sleep=expire)
        self.assertNotIn("publication_attempt",f.records);self.assertTrue(f.paused)

if __name__=="__main__":unittest.main(verbosity=2)
