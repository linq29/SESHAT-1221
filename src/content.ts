import DOMPurify from "dompurify";
import { media } from "./model";
const tags =
  "p h2 h3 h4 h5 h6 strong em b i u s a ul ol li br hr blockquote pre code img sup sub table thead tbody tr th td ruby rt rp figure figcaption".split(
    " ",
  );
export function content(html: string, display = false) {
  const wrap = document.createElement("div");
  wrap.append(
    DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: tags,
      ALLOWED_ATTR: ["src", "title", "alt", "href", "rowspan", "colspan"],
      ALLOW_DATA_ATTR: false,
    })!,
  );
  wrap.querySelectorAll("img").forEach((img) => {
    const src = media(img.getAttribute("src") ?? "");
    if (!src) img.remove();
    else if (display) img.src = src;
  });
  return wrap;
}
export function pasted(html: string) {
  const wrap = document.createElement("div");
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content
    .querySelectorAll(
      "img,picture,source,video,audio,iframe,object,embed,link,style,script,svg",
    )
    .forEach((el) => {
      const parent = el.closest("figure,p");
      el.remove();
      if (
        parent &&
        !parent.textContent?.trim() &&
        !parent.querySelector("table,hr")
      )
        parent.remove();
    });
  wrap.append(
    DOMPurify.sanitize(template.innerHTML, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [...tags, "nav", "span", "h1", "div"],
      ALLOWED_ATTR: ["style", "role", "href", "title", "rowspan", "colspan"],
    })!,
  );
  wrap.querySelectorAll("span").forEach((el) => {
    const s = el.style;
    for (const t of [
      s.fontWeight === "bold" || +s.fontWeight >= 600 ? "strong" : "",
      s.fontStyle === "italic" ? "em" : "",
    ]) {
      if (t) {
        const mark = document.createElement(t);
        mark.append(...el.childNodes);
        el.append(mark);
      }
    }
  });
  wrap.querySelectorAll("h1").forEach((h) => {
    const n = document.createElement("h2");
    n.append(...h.childNodes);
    h.replaceWith(n);
  });
  wrap.querySelectorAll("[style]").forEach((el) => el.removeAttribute("style"));
  return wrap;
}
