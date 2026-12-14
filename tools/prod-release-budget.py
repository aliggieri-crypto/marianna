"""Bounded single-attempt calls for the scoped incremental release.
A failed attempt latches the writer. Inspection requires a fresh read-only
budget and independently observed state; never retry a mutation here.
Limits are engineering ceilings, not a claim about Google account quotas.
"""
import time

def require(ok,code):
    if not ok:raise ValueError(code)

class Budget:
    def __init__(self,roles=1,*,readonly=False,clock=time.monotonic,sleep=time.sleep,cadence=1.5):
        require(type(roles) is int and 1<=roles<=3,"invalid_scope")
        require(cadence>=1.5,"unsafe_cadence")
        self.clock,self.sleep,self.cadence=clock,sleep,cadence
        self.last=None
        self.failed=False
        self.readonly=readonly
        self.limits={"script_get":96+90*roles,"script_write":0 if readonly else 3*roles,
                     "docs_get":16+44*roles,"docs_write":0 if readonly else 6+5*roles,
                     "signed_status":70+50*roles,"signed_write":0 if readonly else 2}
        self.count={k:0 for k in self.limits}
    def call(self,kind,fn,*args):
        require(not self.failed,"request_budget_latched")
        try:
            require(kind in self.count and self.count[kind]<self.limits[kind],"request_budget_exhausted")
            if self.last is not None:self.sleep(max(0,self.cadence-(self.clock()-self.last)))
            self.last=self.clock()
            self.count[kind]+=1
            return fn(*args)
        except Exception:
            self.failed=True
            raise
    def script(self,http):
        def send(method,url,token,body):
            require(method in ("GET","POST","PUT"),"invalid_method")
            return self.call("script_get" if method=="GET" else "script_write",http,method,url,token,body)
        return send
    def docs(self,request):
        def send(method,body):
            require(method in ("GET","POST"),"invalid_method")
            return self.call("docs_get" if method=="GET" else "docs_write",request,method,body)
        return send
    def controller(self,controller):
        budget=self
        class Guard:
            def status(self):return budget.call("signed_status",controller.status)
            def pause(self,req):return budget.call("signed_write",controller.pause,req)
            def resume(self,req):return budget.call("signed_write",controller.resume,req)
        return Guard()
