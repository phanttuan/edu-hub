import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Lỗi bắt được trong kiểm thử, kèm các trường hay kiểm tra */
type CaughtError = Error & { status: number; retryAfterSeconds?: number; interrupted?: boolean; cancelled?: boolean };
const asErr = (e: unknown) => e as CaughtError;
/** Chờ một promise PHẢI thất bại, trả về lỗi */
const failure = (p: Promise<unknown>) =>
  p.then(() => {
    throw new Error("Lẽ ra phải lỗi");
  }, asErr);


/**
 * NC-A9: lớp gọi API — xử lý lỗi, làm mới phiên khi 401, chuyển trang đổi mật khẩu khi 403, hủy bằng AbortSignal,
 * bộ đệm GET (TanStack Query) và xóa đệm sau thao tác ghi.
 * Môi trường node: giả lập `window` TRƯỚC khi nạp module (TanStack Query đọc `isServer` lúc nạp).
 */

vi.mock("../auth/session-sync", () => ({ broadcastLogout: vi.fn() }));

const API = "http://localhost:5000/api/v1";

type FetchMock = ReturnType<typeof vi.fn>;

function jsonResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function setupWindow() {
  const location = {
    origin: "http://localhost:3000",
    pathname: "/teacher/grading",
    search: "?tab=1",
    assign: vi.fn(),
    replace: vi.fn(),
  };
  const storage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
      clear: () => map.clear(),
    };
  };
  vi.stubGlobal("window", { location, addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
  vi.stubGlobal("document", { cookie: "" });
  vi.stubGlobal("localStorage", storage());
  vi.stubGlobal("sessionStorage", storage());
  vi.stubGlobal("navigator", {});
  return location;
}

async function load() {
  vi.resetModules();
  return import("./http-client");
}

let fetchMock: FetchMock;
let location: ReturnType<typeof setupWindow>;

beforeEach(() => {
  location = setupWindow();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiFetch — xử lý lỗi", () => {
  it("ghép tiền tố API, gửi cookie và đặt Content-Type JSON khi body là chuỗi", async () => {
    const { apiFetch } = await load();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await apiFetch("/courses", { method: "POST", body: JSON.stringify({ a: 1 }) });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/courses`);
    expect(init.credentials).toBe("include");
    expect((init.headers as Headers).get("Content-Type")).toBe("application/json");
  });

  it("ném ApiError kèm thông báo của máy chủ và mã trạng thái", async () => {
    const { apiFetch, ApiError } = await load();
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { message: "Tên khóa học không hợp lệ" }));
    const err = await failure(apiFetch("/courses", { method: "POST", body: "{}" }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe("Tên khóa học không hợp lệ");
    expect(err.status).toBe(400);
  });

  it("dùng câu mặc định khi máy chủ không giải thích; 429 kèm thời gian chờ", async () => {
    const { apiFetch } = await load();
    fetchMock.mockResolvedValueOnce(jsonResponse(429, { errors: { retryAfterSeconds: 30 } }));
    const err = await failure(apiFetch("/ai/x", { method: "POST" }));
    expect(err.status).toBe(429);
    expect(err.retryAfterSeconds).toBe(30);
    expect(err.message).toBeTruthy();
  });

  it("502 không lời giải thích → lỗi bị cắt ngang (interrupted)", async () => {
    const { apiFetch, isInterruptedError } = await load();
    fetchMock.mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }));
    const err = await failure(apiFetch("/ai/plan", { method: "POST" }));
    expect(isInterruptedError(err)).toBe(true);
  });

  it("mất mạng ngay khi gọi GET → ApiError status 0, không phải TypeError tiếng Anh", async () => {
    const { apiFetch, ApiError } = await load();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const err = await failure(apiFetch("/courses", { signal: new AbortController().signal }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.interrupted).toBe(false);
  });

  it("phản hồi 204 → undefined thay vì lỗi JSON", async () => {
    const { apiFetch } = await load();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(apiFetch("/x/1", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("isForbiddenError nhận đúng 403", async () => {
    const { ApiError, isForbiddenError } = await load();
    expect(isForbiddenError(new ApiError("x", 403))).toBe(true);
    expect(isForbiddenError(new ApiError("x", 401))).toBe(false);
    expect(isForbiddenError(new Error("x"))).toBe(false);
  });
});

describe("apiFetch — xác thực", () => {
  it("401 → làm mới phiên một lần rồi gọi lại yêu cầu ban đầu", async () => {
    const { apiFetch } = await load();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, {}))
      .mockResolvedValueOnce(jsonResponse(200, {})) // /auth/refresh
      .mockResolvedValueOnce(jsonResponse(200, { data: 1 }));
    await expect(apiFetch("/me/x", { method: "POST" })).resolves.toEqual({ data: 1 });
    expect(fetchMock.mock.calls[1][0]).toBe(`${API}/auth/refresh`);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("nhiều yêu cầu 401 cùng lúc chỉ gọi /auth/refresh MỘT lần", async () => {
    const { refreshSession } = await load();
    let resolveRefresh!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolveRefresh = r)));
    const a = refreshSession();
    const b = refreshSession();
    resolveRefresh(jsonResponse(200, {}));
    await expect(Promise.all([a, b])).resolves.toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("401 sau khi làm mới thất bại → về /login kèm callbackUrl và ném lỗi", async () => {
    const { apiFetch } = await load();
    fetchMock.mockResolvedValueOnce(jsonResponse(401, {})).mockResolvedValueOnce(jsonResponse(401, {}));
    const err = await failure(apiFetch("/x", { method: "POST" }));
    expect(err.status).toBe(401);
    expect(location.assign).toHaveBeenCalledTimes(1);
    const target = new URL(location.assign.mock.calls[0][0]);
    expect(target.pathname).toBe("/login");
    expect(target.searchParams.get("callbackUrl")).toBe("/teacher/grading?tab=1");
  });

  it("skipAuthRedirect: 401 không chuyển trang", async () => {
    const { apiFetch } = await load();
    fetchMock.mockResolvedValueOnce(jsonResponse(401, {})).mockResolvedValueOnce(jsonResponse(401, {}));
    await apiFetch("/x", { method: "POST", skipAuthRedirect: true }).catch(() => {});
    expect(location.assign).not.toHaveBeenCalled();
  });

  it("403 PASSWORD_CHANGE_REQUIRED → chuyển tới trang đổi mật khẩu, giữ đường quay lại", async () => {
    const { apiFetch } = await load();
    fetchMock.mockResolvedValueOnce(jsonResponse(403, { message: "Cần đổi mật khẩu", errors: { code: "PASSWORD_CHANGE_REQUIRED" } }));
    const err = await failure(apiFetch("/x", { method: "POST" }));
    expect(err.status).toBe(403);
    const target = new URL(location.replace.mock.calls[0][0]);
    expect(target.pathname).toBe("/change-password");
    expect(target.searchParams.get("callbackUrl")).toBe("/teacher/grading?tab=1");
  });

  it("403 thông thường: không chuyển trang, nơi gọi tự hiện lỗi tại chỗ", async () => {
    const { apiFetch } = await load();
    fetchMock.mockResolvedValueOnce(jsonResponse(403, { message: "Bài học chưa được xuất bản" }));
    const err = await failure(apiFetch("/x", { method: "POST" }));
    expect(err.message).toBe("Bài học chưa được xuất bản");
    expect(location.replace).not.toHaveBeenCalled();
    expect(location.assign).not.toHaveBeenCalled();
  });
});

describe("apiFetch — hủy yêu cầu", () => {
  it("chuyển AbortSignal xuống fetch và giữ nguyên AbortError", async () => {
    const { apiFetch, isAbortError } = await load();
    const controller = new AbortController();
    fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
      expect(init.signal).toBe(controller.signal);
      return Promise.reject(new DOMException("aborted", "AbortError"));
    });
    controller.abort();
    const err = await failure(apiFetch("/courses", { signal: controller.signal }));
    expect(isAbortError(err)).toBe(true);
  });
});

describe("apiFetch — bộ đệm GET (TanStack Query)", () => {
  it("gộp các GET trùng URL đang chạy thành một lời gọi mạng", async () => {
    const { apiFetch } = await load();
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, { n: 1 })));
    const [a, b] = await Promise.all([apiFetch("/courses"), apiFetch("/courses")]);
    expect(a).toEqual({ n: 1 });
    expect(b).toEqual({ n: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("GET không có cacheTtl: lần sau gọi lại mạng", async () => {
    const { apiFetch } = await load();
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, { n: 1 })));
    await apiFetch("/courses");
    await apiFetch("/courses");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("cacheTtl: dùng lại kết quả trong hạn; thao tác ghi xóa đệm", async () => {
    const { apiFetch } = await load();
    let n = 0;
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url.endsWith("/lessons/1") ? jsonResponse(200, { n: ++n }) : jsonResponse(200, {})),
    );
    expect(await apiFetch("/lessons/1", { cacheTtl: 30_000 })).toEqual({ n: 1 });
    expect(await apiFetch("/lessons/1", { cacheTtl: 30_000 })).toEqual({ n: 1 });
    await apiFetch("/lessons/1", { method: "PATCH", body: "{}" });
    expect(await apiFetch("/lessons/1", { cacheTtl: 30_000 })).toEqual({ n: 3 });
  });

  it("GET đang chạy khi có thao tác ghi: kết quả (có thể đã cũ) không được giữ trong đệm", async () => {
    const { apiFetch, invalidateApiCache } = await load();
    let release!: () => void;
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((r) => (release = () => r(jsonResponse(200, { v: "cũ" })))))
      .mockImplementation(() => Promise.resolve(jsonResponse(200, { v: "mới" })));
    const pending = apiFetch("/lessons/2", { cacheTtl: 30_000 });
    invalidateApiCache();
    release();
    expect(await pending).toEqual({ v: "cũ" });
    expect(await apiFetch("/lessons/2", { cacheTtl: 30_000 })).toEqual({ v: "mới" });
  });

  it("invalidateApiCache(prefix) chỉ xóa URL khớp tiền tố", async () => {
    const { apiFetch, invalidateApiCache } = await load();
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, { t: Math.random() })));
    const me1 = await apiFetch("/users/me", { cacheTtl: 60_000 });
    const c1 = await apiFetch("/courses/1", { cacheTtl: 60_000 });
    invalidateApiCache("/users/me");
    expect(await apiFetch("/users/me", { cacheTtl: 60_000 })).not.toEqual(me1);
    expect(await apiFetch("/courses/1", { cacheTtl: 60_000 })).toEqual(c1);
  });
});

describe("unwrapData", () => {
  it("bóc lớp vỏ { data } và giữ nguyên phản hồi không có vỏ", async () => {
    const { unwrapData } = await load();
    expect(unwrapData({ success: true, data: { id: "1" } })).toEqual({ id: "1" });
    expect(unwrapData({ id: "1" })).toEqual({ id: "1" });
    expect(unwrapData(null)).toBeNull();
  });
});
