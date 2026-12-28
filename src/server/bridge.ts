import http from "node:http";
import { z } from "zod";
import type { QuotaStore } from "./store.js";

const MAX_BODY_BYTES = 512 * 1024;

const BrowserSyncItemSchema = z.object({
  id: z.string().min(1),
  used: z.number().min(0).optional(),
  remaining: z.number().min(0).optional(),
  limit: z.number().min(0).optional(),
  unit: z.string().optional(),
  nextResetAt: z.string().optional(),
  claimedThisMonth: z.boolean().optional(),
  metaMetrics: z
    .array(
      z.object({
        label: z.string(),
        value: z.string(),
      })
    )
    .optional(),
  statusNote: z.string().optional(),
  secondaryLabel: z.string().optional(),
  secondaryUsed: z.number().min(0).optional(),
  secondaryLimit: z.number().min(0).optional(),
  secondaryUnit: z.string().optional(),
  secondaryNextResetAt: z.string().optional(),
  rateLimits: z
    .object({
      tier: z.string().optional(),
      rpm: z.number().min(0).optional(),
      tpm: z.number().min(0).optional(),
      rpd: z.number().min(0).optional(),
      recentPeakRpm: z.number().min(0).optional(),
    })
    .optional(),
  notes: z.string().optional(),
});

const BrowserSyncPayloadSchema = z.object({
  trigger: z.string().optional(),
  items: z.array(BrowserSyncItemSchema).max(100),
});

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return (
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("moz-extension://") ||
    origin.startsWith("edge-extension://")
  );
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  body: unknown,
  origin?: string
): void {
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  } else if (!origin) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Quota-Hub-Token"
  );
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.statusCode = statusCode;
  res.end(JSON.stringify(body));
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf-8").trim();
        if (!raw) {
          resolve({});
          return;
        }
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

export class QuotaBridgeServer {
  private readonly store: QuotaStore;
  private readonly port: number;
  private server: http.Server | null = null;
  private running = false;

  constructor(store: QuotaStore, port: number) {
    this.store = store;
    this.port = port;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public start(): Promise<boolean> {
    return new Promise((resolve) => {
      const server = http.createServer(async (req, res) => {
        const origin =
          typeof req.headers.origin === "string" ? req.headers.origin : undefined;

        if (!isAllowedOrigin(origin)) {
          sendJson(res, 403, { ok: false, error: "Forbidden origin" });
          return;
        }

        if (req.method === "OPTIONS") {
          if (origin) {
            res.setHeader("Access-Control-Allow-Origin", origin);
          }
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
          res.setHeader(
            "Access-Control-Allow-Headers",
            "Content-Type, X-Quota-Hub-Token"
          );
          res.statusCode = 204;
          res.end();
          return;
        }

        const urlPath = (req.url ?? "/").split("?")[0];
        const tokenHeader = req.headers["x-quota-hub-token"];
        const providedToken =
          typeof tokenHeader === "string" ? tokenHeader.trim() : "";
        const expectedToken = this.store.getBridgeToken();
        const authenticated =
          providedToken.length > 0 && providedToken === expectedToken;

        if (req.method === "GET" && urlPath === "/health") {
          const state = this.store.getRawState();
          sendJson(
            res,
            200,
            {
              ok: true,
              service: "google-quota-hub",
              port: this.port,
              authenticated,
              ...(authenticated
                ? {
                    plan: state.plan,
                    lastBrowserSyncAt: state.bridgeMeta?.lastBrowserSyncAt,
                    itemCount: state.items.length,
                  }
                : {}),
            },
            origin
          );
          return;
        }

        if (req.method === "POST" && urlPath === "/sync") {
          if (!authenticated) {
            sendJson(
              res,
              401,
              { ok: false, error: "Unauthorized: invalid X-Quota-Hub-Token" },
              origin
            );
            return;
          }

          try {
            const rawBody = await readJsonBody(req);
            const parsed = BrowserSyncPayloadSchema.parse(rawBody);
            const result = this.store.applyBrowserSync(parsed);
            sendJson(
              res,
              200,
              {
                ok: result.ok,
                updatedIds: result.updatedIds,
                message: result.message,
                syncedAt: result.syncedAt,
              },
              origin
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            sendJson(res, 400, { ok: false, error: msg }, origin);
          }
          return;
        }

        sendJson(res, 404, { ok: false, error: "Not found" }, origin);
      });

      let settled = false;

      server.on("error", (err: NodeJS.ErrnoException) => {
        this.running = false;
        this.store.setBridgeRuntimeInfo({ port: this.port, running: false });
        if (err.code === "EADDRINUSE") {
          console.error(
            `[google-quota-hub] Bridge port 127.0.0.1:${this.port} is already in use; Browser bridge disabled for this process.`
          );
        } else {
          console.error(
            `[google-quota-hub] Bridge server error:`,
            err.message
          );
        }
        if (!settled) {
          settled = true;
          resolve(false);
        }
      });

      server.listen(this.port, "127.0.0.1", () => {
        this.server = server;
        this.running = true;
        this.store.setBridgeRuntimeInfo({ port: this.port, running: true });
        console.error(
          `[google-quota-hub] Browser sync bridge listening on http://127.0.0.1:${this.port}`
        );
        if (!settled) {
          settled = true;
          resolve(true);
        }
      });
    });
  }

  public stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
      this.running = false;
      this.store.setBridgeRuntimeInfo({ port: this.port, running: false });
    }
  }
}
