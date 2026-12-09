import hashlib, json, pathlib, subprocess, sys, tarfile, urllib.request
subprocess.run([sys.executable,"-m","pip","install","--quiet","onnx==1.17.0","onnxruntime==1.32.0","numpy==1.26.4"],check=True)
root=pathlib.Path("/tmp/tcger-cardstream-inspect"); root.mkdir(parents=True,exist_ok=True)
archive=root/"release.tar.gz"
url="https://github.com/Ximilar-com/cardstream/releases/download/v2.0.0/cardstream-segmentation-v2.tar.gz"
with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"TCGer-client-compatibility/1"}),timeout=120) as source, archive.open("wb") as dest:
 while chunk:=source.read(1024*1024): dest.write(chunk)
assert archive.stat().st_size==113620517
assert hashlib.sha256(archive.read_bytes()).hexdigest()=="c740782cdab1a65408b6fd55fe6e9a5070307189e036361597201714eb3bce61"
with tarfile.open(archive,"r:gz") as bundle:
 members=[{"name":m.name,"bytes":m.size,"regular":m.isfile()} for m in bundle.getmembers()]
 member=bundle.getmember("segmentation_model/onnx/model.onnx")
 assert member.isfile() and member.size==130906538
 model=root/"model.onnx"; model.write_bytes(bundle.extractfile(member).read())
assert hashlib.sha256(model.read_bytes()).hexdigest()=="49ed13661765c7a09118000e5f2f6fa3e59071d1e4676ed0b2523b60e052ba2d"
import onnx, collections, importlib.metadata
graph=onnx.load(model)
report={"schemaVersion":1,"scope":"Static model/archive analysis only; no iOS or Core ML runtime execution",
"members":members,"modelBytes":model.stat().st_size,"modelSha256":hashlib.sha256(model.read_bytes()).hexdigest(),
"irVersion":graph.ir_version,"opsets":[{"domain":x.domain,"version":x.version} for x in graph.opset_import],
"operators":dict(sorted(collections.Counter((n.domain+":"+n.op_type) for n in graph.graph.node).items())),
"versions":{x:importlib.metadata.version(x) for x in ["onnx","onnxruntime","numpy"]}}
print("CARDSTREAM_ARCHIVE_REPORT "+json.dumps(report,sort_keys=True),flush=True)
result=subprocess.run([sys.executable,"-m","onnxruntime.tools.check_onnx_model_mobile_usability",str(model)],capture_output=True,text=True,timeout=300)
print("CARDSTREAM_MOBILE_ANALYSIS "+json.dumps({"exitCode":result.returncode,"output":(result.stdout+"\n"+result.stderr)[-16000:]},sort_keys=True),flush=True)
