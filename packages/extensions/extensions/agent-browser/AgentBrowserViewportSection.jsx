(props) => {
  const { useState, useEffect, useRef, useCallback } = React;
  const { data, executeExtensionAction } = props;

  const [port, setPort] = useState(Number(data?.port) || 0);
  const [hasFrame, setHasFrame] = useState(false);
  const canvasRef = useRef(null);

  const drawFrame = useCallback((base64) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const img = new Image();
    img.onload = () => {
      if (canvas.width !== img.width || canvas.height !== img.height) {
        canvas.width = img.width;
        canvas.height = img.height;
      }
      canvas.getContext('2d').drawImage(img, 0, 0);
    };
    img.src = 'data:image/jpeg;base64,' + base64;
  }, []);

  useEffect(() => {
    if (port) return undefined;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const s = await executeExtensionAction('status');
        if (!cancelled && s && s.port) {
          setPort(Number(s.port));
        }
      } catch {
        // Session not started yet - keep polling
      }
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [port, executeExtensionAction]);

  useEffect(() => {
    if (!port) return undefined;
    let disposed = false;
    let ws = null;
    let retryTimer = null;

    const connect = () => {
      if (disposed) return;
      try {
        ws = new WebSocket('ws://127.0.0.1:' + port + '/?maxFps=15');
      } catch {
        retryTimer = setTimeout(connect, 2000);
        return;
      }
      ws.onmessage = (event) => {
        let msg = null;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!msg) return;
        if (msg.type === 'frame' && msg.data) {
          setHasFrame(true);
          drawFrame(msg.data);
        }
      };
      ws.onclose = () => {
        if (!disposed) {
          retryTimer = setTimeout(connect, 2000);
        }
      };
      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // already closing
        }
      };
    };
    connect();

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws) {
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // already closed
        }
      }
    };
  }, [port, drawFrame]);

  if (!port) {
    return (
      <div className="flex h-[140px] flex-col items-center justify-center gap-2 p-4 text-xs text-text-muted">
        <p className="max-w-[90%] text-center opacity-80">
          No browser session yet for this task. Once the agent opens a page, the live view appears here.
        </p>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-[300px] w-full items-center justify-center overflow-hidden">
      <canvas ref={canvasRef} className="max-h-full max-w-full" />
      {!hasFrame && <span className="absolute text-xs text-text-muted">Waiting for browser…</span>}
    </div>
  );
}
