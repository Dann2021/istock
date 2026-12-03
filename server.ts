import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PORT = Number(process.env.PORT ?? 3000);
const BACKEND_HOST = process.env.BACKEND_HOST ?? '127.0.0.1';

async function findAvailablePort(preferredPort: number): Promise<number> {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      const fallback = net.createServer();
      fallback.listen(0, BACKEND_HOST, () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 8015;
        fallback.close(() => resolve(port));
      });
    });
    tester.listen(preferredPort, BACKEND_HOST, () => {
      tester.close(() => resolve(preferredPort));
    });
  });
}

async function isPythonBackendUp(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: BACKEND_HOST,
        port,
        path: '/api/sante',
        timeout: 1000,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { statut?: string; service?: string };
            resolve(
              res.statusCode === 200 &&
                (parsed.statut === 'ok' || parsed.service === 'valmont-fastapi' || parsed.service === 'electrostock-api')
            );
          } catch {
            resolve(false);
          }
        });
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function resolveVenvPythonPath(): string {
  return process.platform === 'win32'
    ? path.resolve(process.cwd(), '.venv/Scripts/python.exe')
    : path.resolve(process.cwd(), '.venv/bin/python');
}

function resolvePythonBin(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  const venvPython = resolveVenvPythonPath();
  if (fs.existsSync(venvPython)) return venvPython;
  return process.platform === 'win32' ? 'python' : 'python3';
}

function hasRequiredPythonPackages(pythonBin: string): boolean {
  const check = spawnSync(pythonBin, ['-c', 'import uvicorn, fastapi, sqlmodel, jwt, redis'], {
    cwd: process.cwd(),
    stdio: 'ignore',
    timeout: 8000,
  });
  return check.status === 0;
}

function runCommandAsync(
  cmd: string,
  args: string[],
  label: string
): Promise<{ code: number | null }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', (chunk) => process.stdout.write(`[${label}] ${chunk}`));
    child.stderr?.on('data', (chunk) => process.stderr.write(`[${label}] ${chunk}`));
    child.on('error', (err) => {
      console.error(`[${label}] Erreur : ${err.message}`);
      resolve({ code: 1 });
    });
    child.on('exit', (code) => resolve({ code }));
  });
}

function downloadFile(url: string, destPath: string, redirects = 5): Promise<void> {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          res.resume();
          downloadFile(res.headers.location, destPath, redirects - 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} lors du téléchargement de ${url}`));
          return;
        }
        const out = fs.createWriteStream(destPath);
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve()));
        out.on('error', reject);
      })
      .on('error', reject);
  });
}

async function ensurePythonEnvironment(): Promise<string> {
  const existing = resolvePythonBin();
  if (hasRequiredPythonPackages(existing)) {
    return existing;
  }

  console.log('[setup] Dépendances Python manquantes : installation automatique dans .venv...');
  const sysPython = process.platform === 'win32' ? 'python' : 'python3';
  const venvPython = resolveVenvPythonPath();

  if (!fs.existsSync(venvPython)) {
    let venvRes = await runCommandAsync(sysPython, ['-m', 'venv', '.venv'], 'python-venv');
    if (venvRes.code !== 0 || !fs.existsSync(venvPython)) {
      venvRes = await runCommandAsync(
        sysPython,
        ['-m', 'venv', '--without-pip', '.venv'],
        'python-venv'
      );
      if (venvRes.code !== 0 || !fs.existsSync(venvPython)) {
        throw new Error('Impossible de créer environnement virtuel Python (.venv).');
      }
    }
  }

  const pipCheck = spawnSync(venvPython, ['-m', 'pip', '--version'], {
    cwd: process.cwd(),
    stdio: 'ignore',
    timeout: 5000,
  });
  if (pipCheck.status !== 0) {
    const getPipPath = path.join(os.tmpdir(), 'valmont-get-pip.py');
    console.log('[setup] Installation de pip dans .venv...');
    await downloadFile('https://bootstrap.pypa.io/get-pip.py', getPipPath);
    const getPipRes = await runCommandAsync(venvPython, [getPipPath, '--quiet'], 'python-pip');
    if (getPipRes.code !== 0) {
      throw new Error('Échec installation de pip dans .venv.');
    }
  }

  const reqFile = path.resolve(process.cwd(), 'backend/requirements.txt');
  const pipRes = await runCommandAsync(
    venvPython,
    ['-m', 'pip', 'install', '--quiet', '-r', reqFile],
    'python-pip'
  );
  if (pipRes.code !== 0 || !hasRequiredPythonPackages(venvPython)) {
    throw new Error('Échec installation des dépendances Python (backend/requirements.txt).');
  }

  console.log('[setup] Environnement Python prêt.');
  return venvPython;
}

function isTcpPortOpen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: 500 });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function ensureLocalRedisIfInstalled(): Promise<void> {
  if (process.env.REDIS_ENABLED === 'false') return;
  const redisUrl = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379/0';
  if (!redisUrl.includes('127.0.0.1:6379') && !redisUrl.includes('localhost:6379')) return;
  if (await isTcpPortOpen('127.0.0.1', 6379)) return;

  const hasRedis = spawnSync('redis-server', ['--version'], { stdio: 'ignore', timeout: 2000 });
  if (hasRedis.status !== 0) return;

  const dataDir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  spawnSync(
    'redis-server',
    ['--daemonize', 'yes', '--bind', '127.0.0.1', '--port', '6379', '--dir', dataDir],
    { cwd: process.cwd(), stdio: 'ignore', timeout: 3000 }
  );
}

interface BackendHandle {
  port: number;
  isReady: () => boolean;
  getError: () => string | null;
  stopChild: () => void;
}

async function ensurePythonBackend(deferBootstrap: boolean): Promise<BackendHandle> {
  const configuredPort = process.env.BACKEND_PORT ? Number(process.env.BACKEND_PORT) : null;
  if (configuredPort && (await isPythonBackendUp(configuredPort))) {
    return {
      port: configuredPort,
      isReady: () => true,
      getError: () => null,
      stopChild: () => {},
    };
  }

  if (process.env.EXTERNAL_BACKEND === 'true' && configuredPort) {
    const extDeadline = Date.now() + 15000;
    while (Date.now() < extDeadline) {
      if (await isPythonBackendUp(configuredPort)) {
        return {
          port: configuredPort,
          isReady: () => true,
          getError: () => null,
          stopChild: () => {},
        };
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return {
      port: configuredPort,
      isReady: () => true,
      getError: () => null,
      stopChild: () => {},
    };
  }

  const targetPort = configuredPort ?? (await findAvailablePort(8015));
  let currentChild: ChildProcess | null = null;
  let shuttingDown = false;
  let ready = false;
  let bootstrapError: string | null = null;
  let crashCount = 0;

  const spawnBackend = (pythonBin: string) => {
    if (shuttingDown) return;
    const child = spawn(pythonBin, ['-m', 'backend.main'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        BACKEND_PORT: String(targetPort),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    currentChild = child;

    child.stdout?.on('data', (chunk) => {
      process.stdout.write(`[fastapi] ${chunk}`);
    });
    child.stderr?.on('data', (chunk) => {
      process.stderr.write(`[fastapi] ${chunk}`);
    });
    child.on('error', (err) => {
      console.error(`[fastapi] Erreur de lancement du processus Python : ${err.message}`);
    });
    child.on('exit', (code, signal) => {
      if (currentChild === child) {
        currentChild = null;
      }
      if (!shuttingDown) {
        crashCount += 1;
        console.warn(
          `[fastapi] Processus arrêté de manière inattendue (code=${code}, signal=${signal}).`
        );
        if (crashCount <= 5) {
          setTimeout(() => {
            if (!shuttingDown) {
              console.log(`[fastapi] Redémarrage automatique sur le port ${targetPort}...`);
              spawnBackend(pythonBin);
            }
          }, 500);
        }
      }
    });
  };

  const boot = async () => {
    try {
      await ensureLocalRedisIfInstalled();
      const pythonBin = await ensurePythonEnvironment();
      spawnBackend(pythonBin);

      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        if (await isPythonBackendUp(targetPort)) {
          crashCount = 0;
          ready = true;
          return;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      console.warn(
        `Avertissement : le backend FastAPI met du temps à répondre sur le port ${targetPort}.`
      );
      ready = true;
    } catch (err) {
      bootstrapError = err instanceof Error ? err.message : String(err);
      console.error(`[fastapi] Échec initialisation Python : ${bootstrapError}`);
    }
  };

  if (deferBootstrap) {
    void boot();
  } else {
    await boot();
  }

  return {
    port: targetPort,
    isReady: () => ready,
    getError: () => bootstrapError,
    stopChild: () => {
      shuttingDown = true;
      if (currentChild && !currentChild.killed) {
        currentChild.kill('SIGTERM');
      }
    },
  };
}

export function createProxyApp(
  backendPort: number,
  isBackendReady: () => boolean = () => true,
  getBackendError: () => string | null = () => null
) {
  const app = express();

  app.use('/api', (req, res) => {
    if (!isBackendReady()) {
      const bootErr = getBackendError();
      res.status(bootErr ? 500 : 503).json({
        erreur: bootErr
          ? `Erreur d'initialisation du backend Python : ${bootErr}`
          : 'Initialisation du backend FastAPI en cours, veuillez patienter quelques secondes...',
      });
      return;
    }

    const targetUrl = req.originalUrl;
    const headers: http.OutgoingHttpHeaders = { ...req.headers };
    const originalHost = req.headers['x-forwarded-host'] ?? req.headers.host;
    if (originalHost) {
      headers['x-forwarded-host'] = originalHost;
    }
    headers['x-forwarded-proto'] = req.headers['x-forwarded-proto'] ?? req.protocol;
    headers.host = `${BACKEND_HOST}:${backendPort}`;

    const proxyReq = http.request(
      {
        hostname: BACKEND_HOST,
        port: backendPort,
        path: targetUrl,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        res.status(proxyRes.statusCode ?? 502);
        for (const [k, v] of Object.entries(proxyRes.headers)) {
          if (v !== undefined && k.toLowerCase() !== 'transfer-encoding') {
            res.setHeader(k, v);
          }
        }
        proxyRes.pipe(res);
      }
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.status(502).json({
          erreur: 'API backend Python indisponible.',
          detail: err.message,
        });
      }
    });

    req.pipe(proxyReq);
  });

  return app;
}

async function startServer() {
  const needsBootstrap =
    process.env.EXTERNAL_BACKEND !== 'true' && !hasRequiredPythonPackages(resolvePythonBin());
  const {
    port: backendPort,
    isReady,
    getError,
    stopChild,
  } = await ensurePythonBackend(needsBootstrap);

  const cleanup = () => {
    stopChild();
  };
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
  process.on('exit', cleanup);

  const app = createProxyApp(backendPort, isReady, getError);
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  if (!isProd) {
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Valmont Gestion actif sur http://localhost:${PORT} (FastAPI Python sur :${backendPort})`
    );
  });
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Erreur au démarrage du serveur :', err);
    process.exit(1);
  });
}
