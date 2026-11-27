#!/usr/bin/env python3
"""Fetch or verify exactly ONE manifest model; never download all models."""
import argparse,hashlib,json,pathlib,subprocess,sys,urllib.parse
base=pathlib.Path(__file__).resolve().parent
manifest=json.loads((base/'manifest.json').read_text())['models']
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('model',choices=[m['name'] for m in manifest])
p.add_argument('--verify',action='store_true',help='verify an existing completed file; no download')
p.add_argument('--url',help='HTTPS URL for this exact conversion; credentials in URLs are rejected')
a=p.parse_args();m=next(m for m in manifest if m['name']==a.model);dest=base/m['file']
def verify(path):
 if path.stat().st_size!=m['bytes']:raise ValueError('size mismatch; incomplete or different conversion')
 h=hashlib.sha256()
 with path.open('rb') as f:
  for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
 if h.hexdigest()!=m['sha256']:raise ValueError('SHA256 mismatch; do not use or publish this file')
 print('verified',m['file'],m['bytes'],m['sha256'])
try:
 if dest.exists():verify(dest);sys.exit(0)
 if a.verify:raise ValueError('completed model file does not exist')
 if any(base.glob(m['file']+'*.downloading')):raise ValueError('another downloader has this model in progress; wait instead of downloading twice')
 url=a.url or m.get('downloadUrl')
 if not url:raise ValueError('No verified published URL yet; provide --url for this exact model conversion, or finish your existing download and use --verify')
 parsed=urllib.parse.urlsplit(url)
 if parsed.scheme!='https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:raise ValueError('use a plain HTTPS URL without credentials, query or fragment')
 part=base/(m['file']+'.part')
 # curl can resume; the final filename is only created after whole-file validation.
 subprocess.run(['curl','--fail','--location','--proto','=https','--proto-redir','=https','--connect-timeout','15','--max-time','7200','--retry','2','--continue-at','-','--output',str(part),url],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 verify(part)
 # A competing downloader must never be overwritten.
 if dest.exists():raise ValueError('destination appeared while downloading; refusing overwrite')
 part.rename(dest)
except (ValueError,OSError,subprocess.CalledProcessError) as e:
 print('Model not ready:',str(e) if not isinstance(e,subprocess.CalledProcessError) else 'HTTPS download failed; partial file kept for bounded resume',file=sys.stderr);sys.exit(1)
