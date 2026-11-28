"""Task-only CONNECT relay. Never decrypts TLS or logs request headers/body."""
import asyncio, json, os, time
from pathlib import Path

WORK = Path(__file__).resolve().parent
HOST, PORT = '127.0.0.1', 27898
active = 0
counts = {'accepted': 0, 'rejected': 0, 'failed': 0}

def allowed(method, authority, version):
    return method == 'CONNECT' and authority.lower() == 'api.deepseek.com:443' and version in ('HTTP/1.0', 'HTTP/1.1')

async def handle(reader, writer):
    global active
    if active >= 4:
        writer.write(b'HTTP/1.1 503 Busy\r\nConnection: close\r\n\r\n')
        await writer.drain(); writer.close(); return
    active += 1
    upstream = None
    try:
        try:
            header = await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'), 5)
            if len(header) > 8192: raise ValueError('large')
            request = header.split(b'\r\n', 1)[0].decode('ascii').split(' ')
            if len(request) != 3 or not allowed(*request): raise ValueError('target')
        except (ValueError, UnicodeError, asyncio.LimitOverrunError, asyncio.IncompleteReadError, asyncio.TimeoutError):
            counts['rejected'] += 1
            writer.write(b'HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
            await writer.drain(); return
        # Always use the fixed upstream hostname; never route user-provided headers.
        remote, upstream = await asyncio.wait_for(asyncio.open_connection('api.deepseek.com', 443), 8)
        counts['accepted'] += 1
        writer.write(b'HTTP/1.1 200 Connection Established\r\n\r\n'); await writer.drain()
        async def pump(src, dst):
            total = 0
            while True:
                data = await asyncio.wait_for(src.read(32768), 180)
                if not data: return
                total += len(data)
                if total > 64 * 1024 * 1024: return
                dst.write(data); await dst.drain()
        a=asyncio.create_task(pump(reader,upstream)); b=asyncio.create_task(pump(remote,writer))
        try:
            await asyncio.wait([a,b],timeout=1800,return_when=asyncio.FIRST_COMPLETED)
        finally:
            a.cancel(); b.cancel(); await asyncio.gather(a,b,return_exceptions=True)
    except (OSError, asyncio.TimeoutError):
        counts['failed'] += 1
    finally:
        if upstream: upstream.close()
        writer.close()
        try: await writer.wait_closed()
        except (OSError, asyncio.CancelledError): pass
        active -= 1

async def main():
    server = await asyncio.start_server(handle, HOST, PORT, limit=8192, backlog=8)
    async with server:
        while not (WORK/'stop.flag').exists():
            tmp=WORK/'proxy-status.tmp'
            # Windows readers/antivirus can temporarily deny delete/replace.
            # Telemetry failure must never terminate the TLS data path.
            try:
                tmp.write_text(json.dumps({'pid':os.getpid(),'updatedEpoch':time.time(),'listen':HOST+':'+str(PORT),'active':active,**counts}),encoding='utf-8')
                os.replace(tmp,WORK/'proxy-status.json')
            except OSError:
                pass  # Retry on the next bounded heartbeat, without logging payloads.
            await asyncio.sleep(2)

if __name__ == '__main__': asyncio.run(main())
