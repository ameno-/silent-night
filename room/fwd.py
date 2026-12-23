import asyncio,sys
LISTEN=("172.17.0.1",18811); TARGET=("127.0.0.1",8811)
async def pipe(r,w):
    try:
        while (d:=await r.read(65536)): w.write(d); await w.drain()
    except Exception: pass
    finally: w.close()
async def h(r,w):
    try: tr,tw=await asyncio.open_connection(*TARGET)
    except Exception: w.close(); return
    await asyncio.gather(pipe(r,tw),pipe(tr,w))
async def main():
    s=await asyncio.start_server(h,*LISTEN); await s.serve_forever()
asyncio.run(main())
