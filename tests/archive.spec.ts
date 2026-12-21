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
        const contents = page.locator(".reading > nav");
        if (width > 900 && await contents.count()) {
          expect(await contents.evaluate(el => el.clientWidth)).toBeGreaterThanOrEqual(200);
        }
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
        await expect.poll(
          () => page.evaluate(() => document.documentElement.scrollWidth),
          { message: `No page overflow at ${width}px` },
        ).toBeLessThanOrEqual(width);
      }
      await page.setViewportSize({ width: 1240, height: 850 });
    }
    await expect(page.getByText("Archive is empty")).toBeVisible();
    await expect(page.locator(".filters [role=combobox]")).toHaveText([
      /^All types/,
      /^All topics/,
      /^Languages/,
      /^Added/,
    ]);
    await widths();
    const languageFilter = page.getByRole("combobox", { name: "Language" });
    await languageFilter.click();
    await expect(page.getByRole("option", { name: "JA" })).toBeVisible();
    await expect(page.getByRole("option", { name: "TC" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(languageFilter).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus-visible")).toHaveCount(1);
    await btn("New article").hover();
    await btn("New article").click();
    await pick("Language", "JA");
    await page.getByPlaceholder("Original URL").fill("https://example.org/one");
    await page.getByPlaceholder("Subtitle").fill("Secondary title");
    await page.getByPlaceholder("Author(s)").fill("Example Author");
    await pick("Source", "Zenn");
    await btn("Published date").click();
    const date = page.getByRole("textbox", { name: "Date (YYYY-MM-DD)" });
    await expect(date).toHaveCSS("font-family", /IBM Plex Sans/);
    await date.fill("2026-12-20");
    await date.press("Enter");
    await expect(btn("Published date")).toContainText("2026-12-20");
    const originalTitle = page.getByPlaceholder("Original title");
    await originalTitle.fill("原文 · 資料 " + "LongTitle".repeat(14));
    await expect(originalTitle).toHaveCSS("outline-style", "none");
    await expect(originalTitle).toHaveCSS("caret-color", "rgb(45, 212, 191)");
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
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    await paste(
      '<h1>第一章</h1><p>正文 <em>Mixed</em> <ruby>字<rt>じ</rt></ruby></p><blockquote>Quote</blockquote><figure><img src="data:image/png;base64,' +
        png +
        '"><figcaption>Pasted caption</figcaption></figure><ul><li><p>First bullet</p></li><li><p>Second bullet</p></li></ul><ol><li><p>First numbered item</p></li></ol><h3>Last</h3>',
    );
    await expect(body.locator("img")).toHaveCount(1);
    await expect(body.locator("h2")).toHaveText("第一章");
    await expect(body.locator("h2")).toHaveCSS("font-weight", "700");
    await expect(body).toHaveCSS("font-family", /Noto Sans/);
    for (const list of ["ul", "ol"]) {
      const item = body.locator(`${list} > li > p`).first();
      await expect(item).toHaveCSS("margin-block-start", "0px");
      await expect(item).toHaveCSS("margin-block-end", "0px");
    }
    await expect(body.locator(":scope > p").first()).toHaveCSS("margin-block-start", "18px");
    await body.focus();
    await expect(body).toHaveCSS("outline-style", "none");
    await expect(body).toHaveCSS("caret-color", "rgb(45, 212, 191)");
    await expect(body).toHaveCSS("box-shadow", "none");
    await page
      .locator(".toolbar:visible input[type=file]")
      .setInputFiles("src-tauri/icons/32x32.png");
    await expect(body.locator("img")).toHaveCount(2);
    await body
      .locator("figcaption")
      .filter({ hasNotText: /Pasted caption/ })
      .click();
    await page.keyboard.insertText("Manual caption");
    await tab("Translation").click();
    await page.getByPlaceholder("Translated title").fill("译文");
    await page.getByPlaceholder("Translated subtitle").fill("译文副标题");
    await expect(page.getByPlaceholder("Author(s)")).toHaveValue("");
    await page.getByPlaceholder("Author(s)").fill("Translation Author");
    await page.getByPlaceholder("Translated URL").fill("https://example.org/translation");
    await pick("Source", "Bilibili");
    await btn("Published date").click();
    await date.fill("2026-12-21");
    await date.press("Enter");
    await paste("<h2>开篇</h2><p>翻译。</p><h3>结束</h3>");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await widths();
    await btn("Done").first().click();
    await expect(page.locator("article")).toHaveAttribute("lang", "zh-CN");
    await expect(page.locator("article .subtitle")).toHaveText("译文副标题");
    await expect(page.getByText("Translation Author via Bilibili")).toBeVisible();
    await expect(page.getByText("Example Author via Zenn")).toHaveCount(0);
    await expect(page.locator("article time")).toHaveAttribute("datetime", "2026-12-21");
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
    await expect(page.locator("article img")).toHaveCount(2);
    await expect(page.locator("article figcaption")).toHaveText([
      "Pasted caption",
      "Manual caption",
    ]);
    await expect(page.locator("article .prose")).toHaveCSS(
      "font-family",
      /Noto Serif/,
    );
    await expect(page.locator("article .subtitle")).toHaveText(
      "Secondary title",
    );
    await expect(page.getByText("Example Author via Zenn")).toBeVisible();
    await expect(page.getByText("Zenn", { exact: true })).toHaveCSS(
      "font-weight",
      "700",
    );
    await expect(btn("Source")).toHaveCSS(
      "background-color",
      "rgb(255, 248, 214)",
    );
    await expect(btn("Source")).toHaveCSS("border-top-width", "1px");
    await expect(btn("Source")).toHaveCSS("border-left-width", "1px");
    await btn("Page Top").click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(page.locator("article em")).toHaveText("Mixed");
    await expect(page.locator("article rt")).toHaveText("じ");
    await expect(page.locator("article blockquote")).toContainText("Quote");
    const prose = page.locator("article .prose");
    for (const list of ["ul", "ol"]) {
      const item = prose.locator(`${list} > li > p`).first();
      await expect(item).toHaveCSS("margin-block-start", "0px");
      await expect(item).toHaveCSS("margin-block-end", "0px");
    }
    await expect(prose.locator(":scope > p").first()).toHaveCSS("margin-block-start", "18px");
    await widths();
    await page
      .getByPlaceholder("Write a private comment…")
      .fill("Private note");
    await btn("Post comment").click();
    await expect(page.getByText("Private note")).toBeVisible();
    await expect(page.getByText("Private note")).toHaveCSS(
      "padding-top",
      "16px",
    );
    await expect(page.locator(".comments")).toHaveCSS(
      "font-family",
      /Noto Sans SC/,
    );
    await expect(
      page.locator(".comments").getByRole("button", { name: "Delete" }),
    ).toHaveCSS("background-color", "rgb(255, 248, 214)");
    await btn("Pin").click();
    await expect(btn("Unpin")).toBeVisible();
    await btn("Edit").first().click();
    await page.getByPlaceholder("Subtitle").fill("Discard this");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await btn("Cancel").last().click();
    await expect(page.locator("article .subtitle")).toHaveText(
      "Secondary title",
    );
    await page.getByRole("link", { name: "SESHAT-1221" }).click();
    await expect(
      page.getByRole("columnheader", { name: "AUTHOR" }),
    ).toBeVisible();
    await expect(
      page.locator(".pinned").getByRole("cell", { name: "Example Author" }),
    ).toBeVisible();
    await expect(page.locator(".pinned .topic-chip")).toHaveCSS(
      "border-top-left-radius",
      "999px",
    );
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
    await page.getByPlaceholder("Account handle").fill("user");
    await pick("Source", "Bilibili");
    await body.evaluate((el) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "searchable post\n\nSecond line");
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(body.locator("p")).toHaveText([
      "searchable post",
      "",
      "Second line",
    ]);
    await btn("Done").first().click();
    await expect(page.locator("article .sns-prose p")).toHaveText([
      "searchable post",
      "",
      "Second line",
    ]);
    await btn("Archive").click();
    await expect(page.getByRole("cell", { name: "Bilibili" })).toBeVisible();
    const shortTitle = page.getByText("@user");
    await expect(shortTitle).toBeVisible();
    expect(
      await shortTitle.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await widths();
    const searchBox = page.getByRole("searchbox");
    await searchBox.fill("searchable");
    await expect(page.getByText("No matching clippings")).toBeVisible();
    await searchBox.fill("example author");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toContainText("Example Author");
    await searchBox.clear();
    await page.getByText("@user").click();
    await btn("Trash").click();
    await page.getByRole("tab", { name: /Trash/ }).click();
    await page.getByText("@user").click();
    await btn("Restore").click();
    const related = page.getByRole("region", { name: "Related contents" });
    const findRelated = related.getByRole("searchbox");
    await findRelated.fill("原文");
    await expect(related.getByRole("button", { name: /^Add #1/ })).toBeVisible();
    await findRelated.fill("#1");
    await related.getByRole("button", { name: /^Add #1/ }).click();
    const relatedTitle = related.getByRole("link", { name: /^#1/ });
    const removeRelated = related.getByRole("button", { name: /^Remove link/ });
    await expect(removeRelated.locator("svg.lucide-trash-2")).toBeVisible();
    await expect(relatedTitle).toHaveCSS("white-space", "nowrap");
    await expect(relatedTitle).toHaveCSS("text-overflow", "ellipsis");
    await expect(relatedTitle).toHaveAttribute("title", (await relatedTitle.innerText()).trim());
    for (const width of [1240, 901, 900, 561, 560, 390]) {
      await page.setViewportSize({ width, height: 850 });
      const layout = await relatedTitle.evaluate((link) => {
        const row = link.parentElement!.getBoundingClientRect();
        const title = link.getBoundingClientRect();
        const icon = link.parentElement!.querySelector("button")!.getBoundingClientRect();
        return {
          clipped: link.scrollWidth > link.clientWidth,
          sameRow: icon.top < title.bottom && icon.bottom > title.top,
          toTheRight: icon.left >= title.right && icon.right <= row.right + 1,
          overflow: document.documentElement.scrollWidth,
        };
      });
      expect(layout).toEqual({ clipped: true, sameRow: true, toTheRight: true, overflow: width });
    }
    await page.setViewportSize({ width: 1240, height: 850 });
    await relatedTitle.click();
    await expect(related.getByRole("link", { name: /^#2/ })).toBeVisible();
    await btn("Edit").first().click();
    await page.getByPlaceholder("Original title").fill("Renamed clipping");
    await btn("Done").first().click();
    await related.getByRole("link", { name: /^#2/ }).click();
    await expect(related.getByRole("link", { name: "#1 · Renamed clipping" })).toBeVisible();
    await related.getByRole("button", { name: /^Remove link/ }).click();
    await expect(related.getByRole("link")).toHaveCount(0);
    await expect(btn("Edit")).toBeVisible();
    await btn("Settings").click();
    await btn("Rename NEWS").click();
    await page.getByRole("textbox", { name: "Rename NEWS" }).fill("Press");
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
    await expect.poll(() => calls.filter((c) => c === "upload").length).toBe(4);
    await expect(body.locator("img")).toHaveCount(2);
    await btn("Done").first().click();
    await expect(page.getByText(/Save failed/)).toBeVisible();
    await btn("Cancel").first().click();
    await page.getByText("Incomplete").click();
    await expect(body.locator("img")).toHaveCount(0);
    await btn("Back").click();
    await expect(page.getByText("Incomplete")).toBeVisible();
    await btn("New article").click();
    await page.getByPlaceholder("Original title").fill("Discard new draft");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await btn("Cancel").first().click();
    await expect(page.getByText("Discard new draft")).toHaveCount(0);
    await expect(page.getByText("Incomplete")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    proc.stdin.end();
  }
});
