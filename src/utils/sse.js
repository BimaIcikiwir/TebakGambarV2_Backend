export function startSSE(res) {
  res
    .status(200)
    .set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
  res.flushHeaders();
}
export async function sendSSE(res, event, data) {
  if (res.destroyed || res.writableEnded) return;
  if (!res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
    await new Promise((resolve) => {
      const done = () => {
        res.off("drain", done);
        res.off("close", done);
        resolve();
      };
      res.once("drain", done);
      res.once("close", done);
    });
}
