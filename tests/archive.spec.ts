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
    await page.exposeFunction("send", async (request: { op: string }) => {
      if (request.op === "backup") return { error: "Backup unavailable" };
      return new Promise((resolve) => {
        calls.push(request.op);
        queue.push((line) => resolve(JSON.parse(line)));
        proc.stdin.write(JSON.stringify(request) + "\n");
      });
    });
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
        if (width > 900 && (await contents.count())) {
          expect(
            await contents.evaluate((el) => el.clientWidth),
          ).toBeGreaterThanOrEqual(200);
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
        await expect
          .poll(
            () => page.evaluate(() => document.documentElement.scrollWidth),
            { message: `No page overflow at ${width}px` },
          )
          .toBeLessThanOrEqual(width);
      }
      await page.setViewportSize({ width: 1240, height: 850 });
    }
    await expect(page.getByText("Archive is empty")).toBeVisible();
    await expect(page.locator(".filters [role=combobox]")).toHaveText([
      /^All types/,
      /^All tags/,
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
    await btn("Scribe").hover();
    await btn("Scribe").click();
    const contentWarning = page.getByRole("alertdialog", {
      name: "Content warning",
    });
    await page.getByPlaceholder("Original URL").fill("invalid");
    await expect(
      page.getByText("UNSAVED CHANGES", { exact: true }),
    ).toBeVisible();
    await expect(contentWarning).toHaveCount(0);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await btn("Done").last().click();
    const saveExit = btn("Save and exit");
    const initialBounds = await saveExit.boundingBox();
    await saveExit.hover();
    await saveExit.evaluate((el) =>
      Promise.all(el.getAnimations().map((animation) => animation.finished)),
    );
    expect(await saveExit.boundingBox()).toEqual(initialBounds);
    await saveExit.click();
    await expect(contentWarning.getByRole("listitem")).toHaveText([
      "Enter an HTTP or HTTPS URL for the original.",
      "Add an original title.",
      "Add original content.",
    ]);
    await expect(contentWarning.locator(".warning-countdown")).toHaveCSS(
      "animation-duration",
      "10s",
    );
    await contentWarning.getByRole("button", { name: "Close warning" }).click();
    await expect(contentWarning).toHaveCount(0);
    await page.clock.install();
    await page.getByPlaceholder("Original URL").fill("");
    await page.getByPlaceholder("Subtitle").fill("Temporary");
    await btn("Done").first().click();
    await btn("Save and exit").click();
    await expect(contentWarning.getByRole("listitem")).toHaveText([
      "Add an original title.",
      "Add original content.",
    ]);
    await page.clock.fastForward(9_000);
    await expect(contentWarning).toBeVisible();
    await page.clock.fastForward(1_000);
    await expect(contentWarning).toHaveCount(0);
    await pick("Language", "JA");
    await page.getByPlaceholder("Original URL").fill("https://example.org/one");
    await page.getByPlaceholder("Subtitle").fill("Secondary title");
    await page.getByPlaceholder("Author(s)").fill("Example Author");
    await pick("Source", "Zenn");
    await btn("Publish date").click();
    const date = page.getByRole("textbox", {
      name: "Date (YYYY-MM-DD or YYYYMMDD)",
    });
    await expect(date).toHaveCSS("font-family", /IBM Plex Sans/);
    await date.fill("20260229");
    await date.press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      "Enter a valid date in YYYY-MM-DD or YYYYMMDD format.",
    );
    await date.fill("20261220");
    await date.press("Enter");
    await expect(btn("Publish date")).toContainText("2026-12-20");
    const dateStyle = (el: Element) => {
      const style = getComputedStyle(el);
      return [style.font, style.backgroundColor, style.border, style.height];
    };
    await page.mouse.move(1, 1);
    await expect(btn("Publish date")).toHaveCSS(
      "background-color",
      "rgb(245, 236, 231)",
    );
    const archiveStyle = await btn("Publish date").evaluate(dateStyle);
    const size = await page
      .getByRole("combobox", { name: "Primary tag" })
      .evaluate((el) => getComputedStyle(el).fontSize);
    await expect(btn("Publish date")).toHaveCSS("font-size", size);
    await expect(page.getByText("Publish date", { exact: true })).toHaveCSS(
      "font-size",
      size,
    );
    const originalTitle = page.getByPlaceholder("Original title");
    await originalTitle.fill("原文 · 資料 " + "LongTitle".repeat(14));
    await expect(originalTitle).toHaveCSS("outline-style", "none");
    await expect(originalTitle).toHaveCSS("caret-color", "rgb(45, 212, 191)");
    await btn("New tag").click();
    await page
      .getByRole("dialog")
      .getByRole("textbox")
      .fill("非常に長いトピック名");
    await btn("Add").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await btn("New tag").click();
    await page.getByRole("dialog").getByRole("textbox").fill("Secondary");
    await btn("Add").click();
    await expect(page.getByLabel("Selected additional tags")).toHaveText(
      "Secondary",
    );
    const body = page.locator(".tiptap:visible");
    const paste = async (html: string, plain = "") =>
      body.evaluate(
        (el, { html, plain }) => {
          const data = new DataTransfer();
          data.setData("text/html", html);
          if (plain) data.setData("text/plain", plain);
          el.dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            }),
          );
        },
        { html, plain },
      );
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
    await expect(body.locator(":scope > p").first()).toHaveCSS(
      "margin-block-start",
      "18px",
    );
    await body.focus();
    await expect(body).toHaveCSS("outline-style", "none");
    await expect(body).toHaveCSS("caret-color", "rgb(45, 212, 191)");
    await expect(body).toHaveCSS("box-shadow", "none");
    await page
      .locator(".toolbar:visible input[type=file]")
      .setInputFiles("src-tauri/icons/32x32.png");
    await expect(body.locator("img")).toHaveCount(2);
    const manualCaption = body
      .locator("figcaption")
      .filter({ hasNotText: /Pasted caption/ });
    await manualCaption.click();
    await paste(
      '<strong>Manual</strong><br><a href="https://example.org/">https://example.org/</a>',
      "Manual\ncaption https://example.org/ ",
    );
    await expect(manualCaption).toHaveText(
      "Manual caption https://example.org/",
    );
    await expect(manualCaption.locator("*")).toHaveCount(0);
    await paste('<img src="https://example.org/caption.png">');
    await expect(manualCaption).toHaveText(
      "Manual caption https://example.org/",
    );
    await expect(body.locator("img")).toHaveCount(2);
    await tab("Translation").click();
    await page.getByPlaceholder("Translated title").fill("译文");
    await page.getByPlaceholder("Translated subtitle").fill("译文副标题");
    await expect(page.getByPlaceholder("Translator name")).toHaveValue("");
    await page.getByPlaceholder("Translator name").fill("Translation Author");
    await page
      .getByPlaceholder("Translated URL")
      .fill("https://example.org/translation");
    await pick("Source", "Bilibili");
    await btn("Publish date").click();
    await date.fill("2026-12-21");
    await date.press("Enter");
    await paste("<h2>开篇</h2><p>翻译。</p><h3>结束</h3>");
    await btn("Save").click();
    await expect(page.getByText("SAVED", { exact: true })).toBeVisible();
    await expect(page.getByText("SAVED", { exact: true })).toHaveCSS("color", "rgb(90, 90, 90)");
    await widths();
    await btn("Done").first().click();
    await expect(page.locator("article")).toHaveAttribute("lang", "zh-CN");
    await expect(page.locator("article h1 + .subtitle")).toHaveText("译文副标题");
    await expect(page.locator("article .subtitle + .row > button:first-child")).toHaveText("Source");
    await expect(page.locator("article .tag-chip").first()).toHaveCSS("border-top", "2px solid rgb(0, 0, 0)");
    const metadata = page.locator("article .reader-meta");
    await expect(metadata.locator(":scope > *")).toHaveText([
      "Source", "Translation Author", "Bilibili", "2026-12-21",
    ]);
    await expect(page.locator("article time")).toHaveAttribute(
      "datetime",
      "2026-12-21",
    );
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
      "Manual caption https://example.org/",
    ]);
    await expect(page.locator("article .prose")).toHaveCSS(
      "font-family",
      /Noto Serif/,
    );
    await expect(page.locator("article .subtitle")).toHaveText(
      "Secondary title",
    );
    await expect(metadata.locator("span + strong")).toHaveText("Zenn");
    await expect(metadata.locator(":scope > span")).toHaveText("Example Author");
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
    await expect(prose.locator(":scope > p").first()).toHaveCSS(
      "margin-block-start",
      "18px",
    );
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
    await btn("Edit").first().click();
    await page.getByPlaceholder("Subtitle").fill("Temporary edit");
    await btn("Back").click();
    await btn("Exit anyway").click();
    await expect(page.locator("article .subtitle")).toHaveText(
      "Secondary title",
    );
    await btn("Pin").click();
    await expect(btn("Unpin")).toBeVisible();
    await btn("Edit").first().click();
    await page.getByPlaceholder("Subtitle").fill("Discard this");
    await btn("Save").click();
    await expect(page.getByText("SAVED", { exact: true })).toBeVisible();
    await btn("Discard").click();
    await btn("Yes").click();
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
    await expect(page.locator(".pinned .tag-chip")).toHaveCSS(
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
    await btn("Scribe").click();
    await pick("Type", "SNS");
    await pick("Primary tag", "非常");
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
    await btn("Save and exit").click();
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
    await expect(
      related.getByRole("button", { name: /^Add #1/ }),
    ).toBeVisible();
    await findRelated.fill("#1");
    await related.getByRole("button", { name: /^Add #1/ }).click();
    const relatedTitle = related.getByRole("link", { name: /^#1/ });
    const removeRelated = related.getByRole("button", { name: /^Remove link/ });
    await expect(removeRelated.locator("svg.lucide-trash-2")).toBeVisible();
    await expect(relatedTitle).toHaveCSS("white-space", "nowrap");
    await expect(relatedTitle).toHaveCSS("text-overflow", "ellipsis");
    await expect(relatedTitle).toHaveAttribute(
      "title",
      (await relatedTitle.innerText()).trim(),
    );
    for (const width of [1240, 901, 900, 561, 560, 390]) {
      await page.setViewportSize({ width, height: 850 });
      const layout = await relatedTitle.evaluate((link) => {
        const row = link.parentElement!.getBoundingClientRect();
        const title = link.getBoundingClientRect();
        const icon = link
          .parentElement!.querySelector('button[aria-label^="Remove link"]')!
          .getBoundingClientRect();
        return {
          clipped: link.scrollWidth > link.clientWidth,
          sameRow: icon.top < title.bottom && icon.bottom > title.top,
          toTheRight: icon.left >= title.right && icon.right <= row.right + 1,
          overflow: document.documentElement.scrollWidth,
        };
      });
      expect(layout).toEqual({
        clipped: true,
        sameRow: true,
        toTheRight: true,
        overflow: width,
      });
    }
    await page.setViewportSize({ width: 1240, height: 850 });
    await relatedTitle.click();
    await expect(related.getByRole("link", { name: /^#2/ })).toBeVisible();
    await btn("Edit").first().click();
    await page.getByPlaceholder("Original title").fill("Renamed clipping");
    await btn("Done").first().click();
    await btn("Save and exit").click();
    await related.getByRole("link", { name: /^#2/ }).click();
    await expect(
      related.getByRole("link", { name: "#1 · Renamed clipping" }),
    ).toBeVisible();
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
    await btn("Scribe").click();
    await page.getByPlaceholder("Original URL").fill("https://example.org/one");
    await expect(page.getByText("URL already saved · #1")).toBeVisible();
    await page.getByPlaceholder("Original title").fill("Incomplete");
    await btn("Done").click();
    await btn("Save as draft").click();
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
    await btn("Discard").click();
    await btn("Yes").click();
    await page.getByText("Incomplete").click();
    await expect(body.locator("img")).toHaveCount(0);
    await btn("Discard").click();
    await btn("Yes").click();
    await expect(page.getByText("Incomplete")).toBeVisible();
    await btn("Scribe").click();
    await page.getByPlaceholder("Original title").fill("Discard new draft");
    await btn("Save").click();
    await expect(page.getByText("SAVED", { exact: true })).toBeVisible();
    await btn("Discard").click();
    await btn("Yes").click();
    await expect(page.getByText("Discard new draft")).toHaveCount(0);
    await expect(page.getByText("Incomplete")).toBeVisible();
    await btn("Settings").click();
    await tab("ACCOUNTS").click();
    await expect(tab("Platforms")).toHaveCount(0);
    for (const platform of ["Monado", "Bilibili", "AO3", "Weibo", "Zenn"]) {
      await btn("Add platform").click();
      await page.getByRole("textbox", { name: "Add platform" }).fill(platform);
      await btn("Add").click();
      await expect(
        page.getByRole("combobox", { name: "Platform" }),
      ).toContainText(platform);
    }
    await pick("Platform", "Monado");
    await expect(
      page.locator('img[src="/platforms/mastodon.svg"]'),
    ).toBeVisible();
    await pick("Platform", "Zenn");
    await page
      .getByLabel("Icons", { exact: true })
      .setInputFiles("src-tauri/icons/32x32.png");
    await expect(btn("Clear icon")).toBeVisible();
    await page.getByPlaceholder("Handle").fill("example_writer");
    await page
      .getByLabel("Publication URL prefix")
      .fill("https://example.org/posts/");
    await btn("Add account").click();
    await expect(page.getByText("example_writer · Zenn")).toBeVisible();
    await btn("Close pop-up").click();
    await btn("Compose").click();
    await page.getByPlaceholder("Original title").fill("Example work");
    await body.fill("Example text");
    await expect(
      page.getByText("UNSAVED CHANGES", { exact: true }),
    ).toBeVisible();
    await page.clock.fastForward(2500);
    await expect(
      page.getByText("UNSAVED CHANGES", { exact: true }),
    ).toBeVisible();
    await expect(btn("Undo")).toHaveCount(0);
    const para = page
      .getByRole("combobox", { name: "Text style" })
      .getByText("Para.", { exact: true });
    await expect(para).toBeVisible();
    expect(await para.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    for (const format of [
      "Underline",
      "Strikethrough",
      "Superscript",
      "Subscript",
    ])
      await expect(btn(format)).toBeVisible();
    const right = (el: Element) => el.getBoundingClientRect().right;
    expect(await btn("Done").evaluate(right)).toBeCloseTo(
      await page.locator(".compose aside").evaluate(right),
      0,
    );
    await btn("Add publication").click();
    await page.mouse.move(1, 1);
    await expect(btn("Publish date")).toHaveCSS(
      "background-color",
      "rgb(245, 236, 231)",
    );
    expect(await btn("Publish date").evaluate(dateStyle)).toEqual(archiveStyle);
    const accountPicker = page.getByRole("combobox", {
      name: "Publishing account",
    });
    await accountPicker.click();
    const accountOption = page.getByRole("option", { name: /example_writer/ });
    await expect(accountOption.locator("img").locator("..")).toHaveCSS(
      "column-gap",
      "8px",
    );
    await accountOption.click();
    await expect(accountPicker.locator("img").locator("..")).toHaveCSS(
      "column-gap",
      "8px",
    );
    await page.getByRole("combobox", { name: "Publish Status" }).click();
    await page.getByRole("option", { name: "Published", exact: true }).click();
    await page.getByLabel("Post ID").fill("001");
    await expect(page.getByLabel("URL", { exact: true })).toHaveCount(0);
    await expect(btn("Save details")).toHaveCount(0);
    await btn("Save").click();
    await expect(page.getByText("SAVED", { exact: true })).toBeVisible();
    await tab("Translation").click();
    await page.getByPlaceholder("Translated title").fill("作品");
    await btn("Save").click();
    await btn("Done").click();
    await expect(page).toHaveURL(/works\/1\/$/);
    await expect(page.getByText("Unknown", { exact: true })).toBeVisible();
    await expect(page.getByText(/Published as/)).toHaveCount(0);
    await tab("Original").click();
    await expect(
      page.getByText("Published as example_writer at Zenn"),
    ).toBeVisible();
    await expect(btn("Source")).toBeVisible();
    await expect(metadata.locator("button:first-child + span")).toHaveText(
      "Published as example_writer at Zenn",
    );
    await findRelated.fill("#1");
    await related.getByRole("button", { name: /^Add #1/ }).click();
    await related.getByRole("link", { name: /^#1/ }).click();
    await expect(related.getByText("REFERENCED BY")).toBeVisible();
    await related.getByRole("link", { name: /Example work/ }).click();
    await btn("Edit").first().click();
    await page.getByLabel("Post ID").fill("  ");
    await page.getByPlaceholder("Original title").fill("Saved work");
    await btn("Save").click();
    await page.getByPlaceholder("Original title").fill("Later edit");
    await btn("Done").click();
    await btn("Exit anyway").click();
    await expect(page.locator("article h1")).toHaveText("Saved work");
    await expect(btn("Source")).toHaveCount(0);
    await expect(
      page.getByText("Published as example_writer at Zenn"),
    ).toBeVisible();
    await btn("Backup").click();
    const backupWarning = page.locator(
      '[data-sonner-toast][data-type="error"]',
    );
    await expect(backupWarning).toContainText("Backup unavailable");
    await expect(backupWarning.locator(".warning-countdown")).toHaveCSS(
      "stroke",
      "rgb(250, 229, 131)",
    );
    await page.clock.fastForward(10_000);
    await expect(backupWarning).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    proc.stdin.end();
  }
});
