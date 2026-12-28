import { BrowserWindow, shell } from "@electron/remote";
import { randomBytes } from "crypto";
import { createServer, type Server, type ServerResponse } from "http";

export type OAuthAuthorize = (authUrl: string, redirectUrl: string, signal?: AbortSignal) => Promise<string>;

export function abortError(): Error {
	const error = new Error("OAuth authorization was aborted.");
	error.name = "AbortError";
	return error;
}

export function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) throw abortError();
}

export function openOAuthWindow(authUrl: string, redirectUrl: string, signal?: AbortSignal): Promise<string> {
	if (signal?.aborted) return Promise.reject(abortError());
	let configuredRedirect: URL;
	try {
		configuredRedirect = new URL(redirectUrl);
	} catch {
		return Promise.reject(new Error(`Invalid OAuth redirect URL: ${redirectUrl}`));
	}
	return new Promise((resolve, reject) => {
		const win = new BrowserWindow({ width: 600, height: 700, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: `task-syncer-oauth-${randomBytes(16).toString("hex")}` } });
		let settled = false;
		let callbackServer: Server | undefined;
		const cleanup = () => {
			signal?.removeEventListener("abort", abort);
			win.webContents.removeListener("will-redirect", inspect);
			win.webContents.removeListener("will-navigate", inspect);
			win.removeListener("closed", closed);
			callbackServer?.close();
			callbackServer = undefined;
		};
		const finish = (error?: Error, url?: string) => {
			if (settled) return;
			settled = true;
			cleanup();
			if (!win.isDestroyed()) win.close();
			if (error) reject(error); else resolve(url!);
		};
		const inspect = (event: { preventDefault(): void }, url: string) => {
			try {
				const parsed = new URL(url);
				if (!isSameRedirect(parsed, configuredRedirect)) return;
				event.preventDefault();
				const error = parsed.searchParams.get("error");
				finish(error ? new Error(`OAuth authorization failed: ${error}`) : undefined, url);
			} catch (error) {
				finish(error instanceof Error ? error : new Error(String(error)));
			}
		};
		const abort = () => finish(abortError());
		const closed = () => finish(new Error("OAuth login window was closed."));
		callbackServer = startLoopbackRedirectServer(configuredRedirect, finish);
		win.webContents.setWindowOpenHandler((details: { url: string }) => {
			if (!settled && details.url) void win.loadURL(details.url).catch((error: Error) => finish(error));
			return { action: "deny" };
		});
		win.webContents.on("will-redirect", inspect);
		win.webContents.on("will-navigate", inspect);
		win.on("closed", closed);
		signal?.addEventListener("abort", abort, { once: true });
		if (signal?.aborted) { abort(); return; }
		void win.loadURL(authUrl).catch((error: Error) => finish(error));
	});
}

/** Keep TickTick consent and Google sign-in in the same browser session. */
export async function openTickTickAuthorization(authUrl: string, redirectUrl: string, signal?: AbortSignal): Promise<string> {
	throwIfAborted(signal);
	const redirect = new URL(redirectUrl);
	if (redirect.protocol !== "http:" || !isLoopbackHost(redirect.hostname))
		return openOAuthWindow(authUrl, redirectUrl, signal);
	const auth = new URL(authUrl);
	const state = auth.searchParams.get("state");
	if (auth.origin !== "https://ticktick.com" || auth.pathname !== "/oauth/authorize" || !state)
		throw new Error("Invalid TickTick authorization URL.");
	return new Promise<string>((resolve, reject) => {
		const abort = () => finish(abortError());
		const timeout = window.setTimeout(() => finish(new Error("TickTick login timed out. Connect again.")), 300_000);
		let settled = false;
		function finish(error?: Error, url?: string) {
			if (settled) return;
			settled = true;
			window.clearTimeout(timeout);
			signal?.removeEventListener("abort", abort);
			server?.close();
			if (error) reject(error);
			else resolve(url!);
		}
		const server = startLoopbackRedirectServer(redirect, finish, state);
		if (!server) return finish(new Error("Invalid OAuth callback port."));
		signal?.addEventListener("abort", abort, { once: true });
		server.once("error", () => finish(new Error("Cannot listen on the TickTick callback port. Close any pending login and retry.")));
		server.once("listening", () => {
			if (settled) { server.close(); return; }
			void Promise.resolve().then(() => shell.openExternal(authUrl))
				.catch(() => finish(new Error("Could not open the default browser for TickTick.")));
		});
	});
}

function startLoopbackRedirectServer(configuredRedirect: URL, finish: (error?: Error, url?: string) => void, expectedState?: string): Server | undefined {
	if (configuredRedirect.protocol !== "http:" || !isLoopbackHost(configuredRedirect.hostname)) return undefined;
	const port = Number(configuredRedirect.port || "80");
	if (!Number.isInteger(port) || port <= 0 || port > 65535) return undefined;
	const server = createServer((request, response) => {
		const callbackUrl = `${configuredRedirect.protocol}//${configuredRedirect.host}${request.url ?? "/"}`;
		try {
			const parsed = new URL(callbackUrl);
			if (expectedState) {
				// RFC 6749 §4.1.2: ignore extension fields, retaining every registered
				// query value for the exact redirect check (including duplicates).
				for (const key of Array.from(parsed.searchParams.keys())) {
					if (!configuredRedirect.searchParams.has(key) && !["code", "state", "error"].includes(key))
						parsed.searchParams.delete(key);
				}
			}
			if (!isSameRedirect(parsed, configuredRedirect)) {
				writeOAuthResponse(response, 404, "OAuth callback did not match the registered path or query parameters.");
				return;
			}
			if (expectedState) {
				const states = parsed.searchParams.getAll("state");
				const code = parsed.searchParams.get("code");
				const error = parsed.searchParams.get("error");
				if (request.method !== "GET" || (!code && !error) ||
					parsed.searchParams.getAll("code").length + parsed.searchParams.getAll("error").length !== 1) {
					writeOAuthResponse(response, 400, "OAuth callback did not match the expected response. No authorization result received.");
					return;
				}
				if (states.length !== 1 || states[0] !== expectedState) {
					const reason = !states.length ? "TickTick did not return the login state." :
						"OAuth callback did not match the current login state.";
					writeOAuthResponse(response, 400, reason + " Close old login tabs and start a new connection in Obsidian.");
					return;
				}
			}
			const error = parsed.searchParams.get("error");
			writeOAuthResponse(response, error ? 400 : 200, error ? "OAuth authorization failed. You can return to Obsidian." : "OAuth authorization received. You can return to Obsidian.");
			finish(error ? new Error(`OAuth authorization failed: ${error}`) : undefined, expectedState ? parsed.href : callbackUrl);
		} catch (error) {
			writeOAuthResponse(response, 400, "OAuth callback was invalid. You can return to Obsidian.");
			finish(error instanceof Error ? error : new Error(String(error)));
		}
	});
	server.on("error", () => undefined);
	server.listen(port, configuredRedirect.hostname.replace(/^\[|\]$/g, ""));
	return server;
}

function isLoopbackHost(hostname: string): boolean {
	return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

function writeOAuthResponse(response: ServerResponse, statusCode: number, message: string): void {
	response.writeHead(statusCode, { "Referrer-Policy": "no-referrer", "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
	response.end(message);
}

function isSameRedirect(callback: URL, configured: URL) {
	if (callback.protocol !== configured.protocol || callback.host !== configured.host || callback.pathname !== configured.pathname) return false;
	const oauthResponseParameters = new Set(["code", "state", "error", "error_description", "error_uri", "client_info", "clientdata"]);
	const fixedCallback = Array.from(callback.searchParams)
		.filter(([key]) => !oauthResponseParameters.has(key))
		.map(([key, value]) => `${key}\u0000${value}`)
		.sort();
	const fixedConfigured = Array.from(configured.searchParams)
		.map(([key, value]) => `${key}\u0000${value}`)
		.sort();
	return fixedCallback.length === fixedConfigured.length
		&& fixedCallback.every((entry, index) => entry === fixedConfigured[index]);
}

export function isExactRedirect(callback: string, configured: string) { return isSameRedirect(new URL(callback), new URL(configured)); }
