#!/usr/bin/env python3
"""Train a small, explicit-policy classifier and convert it for RK3576.

Training uses synthetic policy-labelled events, not real human presence data.
Features: routine, observation, alert, complexity, severity, motion, repeated, unknown.
"""
import json
import pathlib
import numpy as np
import onnx
from onnx import helper, TensorProto, numpy_helper
from rknn.api import RKNN

HERE = pathlib.Path(__file__).resolve().parent
rng = np.random.default_rng(3576)

def dataset(count):
    kind = rng.integers(0,4,count)
    x = np.zeros((count,8),np.float32)
    for k, col in [(0,0),(1,1),(2,2),(3,7)]:
        x[kind==k,col]=1
    x[:,3]=np.where(kind==2,rng.uniform(.65,1,count),rng.uniform(0,.2,count))
    x[:,4]=np.where(kind==2,rng.uniform(.7,1,count),rng.uniform(0,.35,count))
    x[:,5]=np.where(kind==1,rng.uniform(.3,1,count),rng.uniform(0,.2,count))
    x[:,6]=np.where(kind==2,rng.uniform(.5,1,count),rng.uniform(0,.3,count))
    y=np.where(kind==2,2,np.where(kind==0,0,1))
    return x,y

x,y=dataset(4096)
w1=rng.normal(0,.2,(8,16)).astype(np.float32)
b1=np.zeros(16,np.float32)
w2=rng.normal(0,.2,(16,3)).astype(np.float32)
b2=np.zeros(3,np.float32)
for _ in range(700):
    i=rng.integers(0,len(x),128)
    xi=x[i]; yi=y[i]
    h0=xi@w1+b1
    h=np.maximum(h0,0)
    logits=h@w2+b2
    p=np.exp(logits-logits.max(axis=1,keepdims=True))
    p/=p.sum(axis=1,keepdims=True)
    p[np.arange(len(i)),yi]-=1
    p/=len(i)
    dh=p@w2.T*(h0>0)
    w2-=.12*h.T@p
    b2-=.12*p.sum(axis=0)
    w1-=.12*xi.T@dh
    b1-=.12*dh.sum(axis=0)
test,labels=dataset(768)
accuracy=float((np.argmax(np.maximum(test@w1+b1,0)@w2+b2,axis=1)==labels).mean())
assert accuracy>=.98
inits=[numpy_helper.from_array(v,name) for name,v in [
    ("W1",w1.T.reshape(16,8,1,1)),("B1",b1),("W2",w2.T.reshape(3,16,1,1)),("B2",b2)]]
graph=helper.make_graph([
    helper.make_node("Conv",["features","W1","B1"],["hidden"],kernel_shape=[1,1]),
    helper.make_node("Relu",["hidden"],["relu"]),
    helper.make_node("Conv",["relu","W2","B2"],["logits"],kernel_shape=[1,1]),
],"astra_decision",[helper.make_tensor_value_info("features",TensorProto.FLOAT,[1,8,1,1])],
  [helper.make_tensor_value_info("logits",TensorProto.FLOAT,[1,3,1,1])],inits)
model=helper.make_model(graph,opset_imports=[helper.make_opsetid("",12)])
model.ir_version=8
onnx.checker.check_model(model)
onnx_path=HERE/"decision.onnx"
onnx.save(model,onnx_path)
rknn=RKNN(verbose=False)
try:
    assert rknn.config(target_platform="rk3576")==0
    assert rknn.load_onnx(model=str(onnx_path))==0
    assert rknn.build(do_quantization=False)==0
    assert rknn.export_rknn(str(HERE/"decision.rknn"))==0
finally:rknn.release()
(HERE/"training-result.json").write_text(json.dumps({"seed":3576,"trainingCount":len(x),"syntheticHoldoutCount":len(test),"syntheticAccuracy":accuracy,
    "features":["routine","observation","alert","complexity","severity","motion","repeated","unknown"]},indent=2)+"\n")
print("Synthetic policy holdout",accuracy)
