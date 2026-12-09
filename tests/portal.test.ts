import { describe, expect, it } from "vitest";
import {
  BASE_URL,
  CookieJar,
  buildMonthwiseUrl,
  extractStudentId,
  fetchMonthwiseHtml,
  verifyPortalCredentials,
} from "../src/lib/portal";

describe("portal client", () => {
  it("extracts student ID from MyCalendar HTML", () => {
    expect(extractStudentId("<script>var STU_Id = 1234;</script>")).toBe(1234);
    expect(extractStudentId("<script>var STU_Id = 5678;</script>")).toBe(5678);
    expect(() => extractStudentId("<html>No student ID</html>")).toThrow();
  });

  it("formats Monthwise URL parameters identically to portal expectation", () => {
    const url = new URL(buildMonthwiseUrl("2026-12-01", "1234"));
    expect(url.pathname).toBe("/Home/MyCalendarMonthwise");
    expect(url.searchParams.get("STU_Id")).toBe("1234");
    expect(url.searchParams.get("INS_Id")).toBe("0");
    expect(url.searchParams.get("AAS_Id")).toBe("0");
    expect(url.searchParams.get("date")).toBe("Tue Dec 01 2026");
  });

  it("fetches monthwise HTML via POST and validates cnt-month marker", async () => {
    const jar = new CookieJar();
    const mockFetch: typeof fetch = async (input, init) => {
      expect(init?.method).toBe("POST");
      expect(String(input)).toContain("/Home/MyCalendarMonthwise");
      return new Response('<div class="cnt-month"></div>', { status: 200 });
    };

    const html = await fetchMonthwiseHtml(jar, "2026-12-01", "1234", mockFetch);
    expect(html).toContain("cnt-month");

    const badFetch: typeof fetch = async () =>
      new Response("<html>Login page</html>", { status: 200 });
    await expect(
      fetchMonthwiseHtml(jar, "2026-12-01", "1234", badFetch)
    ).rejects.toThrow();
  });

  it("performs ASP.NET anti-forgery login flow with cookies and redirects", async () => {
    const calls: Array<{ url: string; method: string; cookie?: string; body?: string }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method,
        cookie: headers.get("Cookie") ?? undefined,
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (url === `${BASE_URL}/User/Login` && method === "GET") {
        return new Response(
          `<form id="loginForm">
            <input type="hidden" name="__RequestVerificationToken" value="anti-csrf-tok" />
            <input type="email" name="Email" />
            <input type="password" name="Password" />
          </form>`,
          {
            status: 200,
            headers: { "set-cookie": "__RequestVerificationToken=cookie-tok; Path=/; HttpOnly" },
          }
        );
      }

      if (url === `${BASE_URL}/User/Login` && method === "POST") {
        return new Response(null, {
          status: 302,
          headers: {
            location: "/Home/STU_Dashboard",
            "set-cookie": ".AspNet.ApplicationCookie=session-123; Path=/; HttpOnly",
          },
        });
      }

      if (url === `${BASE_URL}/Home/STU_Dashboard` && method === "GET") {
        return new Response("<html>Dashboard</html>", { status: 200 });
      }

      if (url === `${BASE_URL}/Home/MyCalendar` && method === "GET") {
        return new Response("<script>var STU_Id = 9001;</script>", { status: 200 });
      }

      return new Response("Not found", { status: 404 });
    };

    const result = await verifyPortalCredentials("user@iimamritsar.ac.in", "secret", mockFetch);
    expect(result.sid).toBe(9001);

    const postCall = calls.find((c) => c.method === "POST");
    expect(postCall?.cookie).toContain("__RequestVerificationToken=cookie-tok");
    expect(postCall?.body).toContain("__RequestVerificationToken=anti-csrf-tok");
    expect(postCall?.body).toContain("Email=user%40iimamritsar.ac.in");

    const calCall = calls.find((c) => c.url.endsWith("/Home/MyCalendar"));
    expect(calCall?.cookie).toContain(".AspNet.ApplicationCookie=session-123");
  });
});
