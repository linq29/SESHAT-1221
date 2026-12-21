import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";

test("capture, read, manage and restore offline", async ({ page }) => {
  const proc = spawn("src-tauri/target/debug/examples/ui_test");
  const queue: ((s: string) => void)[] = [];
  createInterface({ input: proc.stdout }).on("line", (line) =>
    queue.shift()!(line),
  );
  const errors: string[] = [];
  const embedded: string[] = [];
  const calls: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  try {
    await page.exposeFunction(
      "send",
      async (request: { op: string }) =>
        new Promise((resolve) => {
          calls.push(request.op);
          queue.push((line) => resolve(JSON.parse(line)));
          proc.stdin.write(JSON.stringify(request) + "\n");
        }),
    );
    await page.addInitScript(() => {
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          invoke: async (_: string, p: unknown) => {
            const r = await (window as any).send(p);
            if (r.error) throw Error(r.error);
            return r.data;
          },
          convertFileSrc: () => "/file",
        },
      });
    });
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.host === "example.invalid") embedded.push(u.href);
      if (u.host !== "test.local") return route.abort();
      return route.fulfill({
        path: resolve(
          u.pathname.startsWith("/media/")
            ? "src-tauri/icons/32x32.png"
            : "web-dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
        ),
      });
    });
    await page.goto("http://test.local/");
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const tab = (name: string) => page.getByRole("tab", { name, exact: true });
    const pick = async (name: string, value: string) => {
      await page.getByRole("combobox", { name, exact: true }).click();
      await page.getByRole("option", { name: value }).click();
    };
    async function widths() {
      for (const width of [1240, 901, 900, 561, 560, 390]) {
        await page.setViewportSize({ width, height: 850 });
        if (process.env.VISUAL)
          await page.screenshot({
            path:
              process.env.VISUAL +
              "/" +
              ((await page.locator("article").count())
                ? "read"
                : (await page.locator(".paper").count())
                  ? "edit"
                  : (await page.locator("tbody").count())
                    ? "list"
                    : "empty") +
              width +
              ".png",
          });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          String(width),
        ).toBeLessThanOrEqual(width);
      }
      await page.setViewportSize({ width: 1240, height: 850 });
    }
    await expect(page.getByText("Archive is empty")).toBeVisible();
    await widths();
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus-visible")).toHaveCount(1);
    await btn("New article").hover();
    await btn("New article").click();
    await pick("Language", "JA");
    await page.getByPlaceholder("Original URL").fill("https://example.org/one");
    await page
      .getByPlaceholder("Original title")
      .fill("原文 · 資料 " + "LongTitle".repeat(14));
    await btn("New topic").click();
    await page
      .getByRole("dialog")
      .getByRole("textbox")
      .fill("非常に長いトピック名");
    await btn("Add").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const body = page.locator(".tiptap:visible");
    const paste = async (html: string) =>
      body.evaluate((el, html) => {
        const data = new DataTransfer();
        data.setData("text/html", html);
        el.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, html);
    await paste(
      '<h1>第一章</h1><p>正文 <em>Mixed</em> <ruby>字<rt>じ</rt></ruby></p><blockquote>Quote</blockquote><img src="https://example.invalid/test.png"><h3>Last</h3>',
    );
    await expect(body.locator("img")).toHaveCount(0);
    await expect(body.locator("h2")).toHaveText("第一章");
    expect(calls).not.toContain("upload");
    await page
      .locator(".toolbar:visible input[type=file]")
      .setInputFiles("src-tauri/icons/32x32.png");
    await expect(body.locator("img")).toHaveCount(1);
    await tab("Translation").click();
    await page.getByPlaceholder("Translated title").fill("译文");
    await paste("<h2>开篇</h2><p>翻译。</p><h3>结束</h3>");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await widths();
    await btn("Add to archive").click();
    await expect(page.locator("article")).toHaveAttribute("lang", "zh-CN");
    await tab("Original").click();
    await page.getByRole("link", { name: "Last" }).click();
    await expect
      .poll(() =>
        page
          .locator(".prose h3")
          .evaluate((el) => Math.round(el.getBoundingClientRect().top)),
      )
      .toBe(35);
    await expect(page.locator("nav .bg-primary")).toHaveText("Last");
    await expect(page.locator("article img")).toHaveCount(1);
    await expect(page.locator("article em")).toHaveText("Mixed");
    await expect(page.locator("article rt")).toHaveText("じ");
    await expect(page.locator("article blockquote")).toContainText("Quote");
    expect(embedded).toEqual([]);
    await widths();
    await page
      .getByPlaceholder("Write a private comment…")
      .fill("Private note");
    await btn("Post comment").click();
    await expect(page.getByText("Private note")).toBeVisible();
    await btn("Pin").click();
    await expect(btn("Unpin")).toBeVisible();
    await btn("Archive").click();
    await expect(page.locator(".pinned")).toHaveCount(1);
    const link = page.locator(".pinned a");
    await expect(link).toHaveText("原文 · 資料 " + "LongTitle".repeat(14));
    await expect(link).toHaveCSS("text-overflow", "ellipsis");
    await expect(link).toHaveCSS("white-space", "nowrap");
    const titleWidth = () => link.evaluate((el) => el.clientWidth);
    const wide = await titleWidth();
    expect(await link.evaluate((el) => el.scrollWidth)).toBeGreaterThan(wide);
    await page.setViewportSize({ width: 901, height: 850 });
    const narrow = await titleWidth();
    expect(narrow).toBeGreaterThan(0);
    expect(narrow).toBeLessThan(wide);
    await page.setViewportSize({ width: 1240, height: 850 });
    expect(await titleWidth()).toBe(wide);
    await expect(link).toHaveAttribute(
      "title",
      "原文 · 資料 " + "LongTitle".repeat(14),
    );
    await btn("New article").click();
    await pick("Type", "SNS");
    await pick("Primary topic", "非常");
    await page.getByPlaceholder("Account handle").fill("@user");
    await body.fill("searchable post");
    await btn("Add to archive").click();
    await btn("Archive").click();
    const shortTitle = page.getByText("@user");
    await expect(shortTitle).toBeVisible();
    expect(
      await shortTitle.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await widths();
    await page.getByRole("searchbox").fill("searchable");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await page.getByText("@user").click();
    await btn("Trash").click();
    await page.getByRole("tab", { name: /Trash/ }).click();
    await page.getByText("@user").click();
    await btn("Restore").click();
    await expect(btn("Edit")).toBeVisible();
    await btn("Settings").click();
    await btn("Rename News").click();
    await page.getByRole("textbox", { name: "Rename News" }).fill("Press");
    await btn("Rename").click();
    await expect(btn("Rename Press")).toBeVisible();
    await btn("Move Press").press("ArrowDown");
    await expect(
      page.getByRole("button", { name: /^Move / }).nth(1),
    ).toHaveAccessibleName("Move Press");
    await btn("Close pop-up").click();
    await btn("New article").click();
    await page.getByPlaceholder("Original URL").fill("https://example.org/one");
    await expect(page.getByText("URL already saved · #1")).toBeVisible();
    await page.getByPlaceholder("Original title").fill("Incomplete");
    await btn("Back").click();
    await page.getByText("Incomplete").click();
    await expect(page.getByPlaceholder("Original title")).toHaveValue(
      "Incomplete",
    );
    await body.evaluate((el) => {
      const d = new DataTransfer();
      d.items.add(
        new File(
          [
            Uint8Array.from(
              atob(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              ),
              (c) => c.charCodeAt(0),
            ),
          ],
          "a.png",
          { type: "image/png" },
        ),
      );
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: d,
          bubbles: true,
          cancelable: true,
        }),
      );
      el.dispatchEvent(
        new DragEvent("drop", {
          dataTransfer: d,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect.poll(() => calls.filter((c) => c === "upload").length).toBe(3);
    await expect(body.locator("img")).toHaveCount(2);
    await btn("Add to archive").click();
    await expect(page.getByText(/Save failed/)).toBeVisible();
    await btn("Back").click();
    await expect(page.getByText("Incomplete")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    proc.stdin.end();
  }
});
