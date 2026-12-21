import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import Superscript from "@tiptap/extension-superscript";
import Subscript from "@tiptap/extension-subscript";
import DOMPurify from "dompurify";
import {
  createElement,
  GripVertical,
  LockKeyhole,
  Pencil,
  Layers,
  Plus,
  Archive,
  Search,
  Settings2,
  Download,
  Trash2,
  FilePenLine,
  Pin,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Newspaper,
  ChevronDown,
  Images,
  Link2,
  List,
  ListOrdered,
  Quote,
  Minus,
  Italic,
  Bold,
  Undo,
  Redo,
  Folder,
  ExternalLink,
  Save,
  SlidersHorizontal,
  X,
} from "lucide";
const $ = (s) => document.querySelector(s),
  all = (s) => Array.from(document.querySelectorAll(s)),
  main = $("main"),
  modal = $("dialog");
const h = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const icon = (i) =>
  createElement(i, { width: 18, height: 18, "stroke-width": 2 }).outerHTML;
const btn = (id, s, i, c = "") =>
  '<button class="' +
  c +
  '" id="' +
  id +
  '">' +
  (i ? icon(i) : "") +
  s +
  "</button>";
const opt = (list, v) =>
  list
    .map(
      (x) =>
        '<option value="' + h(x) + '"' + (x === v ? " selected" : "") + ">" + h(x) + "</option>",
    )
    .join("");
const types = {
    News: "📰",
    Interview: "🎙",
    Journal: "📓",
    SNS: "💬",
    Reference: "📚",
    Other: "📄",
  },
  langs = { EN: "en", JA: "ja", ZH: "zh-CN", TC: "zh-TW", Other: "und" };
const emoji = (name) => {
  const key = cfg.categoryIds.types[name];
  const glyph = types[cfg.typeIcons[key]] ?? types.Other;
  return '<span class="emoji" title="' + h(name) + '">' + glyph + "</span>";
};
const addedDate = new Intl.DateTimeFormat("sv-SE");
const stamp = (t) =>
  new Date(t).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
let clock;
function toast(s) {
  $("#toast").textContent = s;
  clearTimeout(clock);
  clock = setTimeout(() => ($("#toast").textContent = ""), 5500);
}
window.onunhandledrejection = (e) => toast(e.reason.message);
async function api(op, p = {}) {
  if (op === "save") {
    const ids = cfg.categoryIds;
    p = {
      ...p,
      typeId: ids.types[p.type],
      primaryId: p.primary ? ids.topics[p.primary] : "",
      extraIds: p.extra.map((name) => ids.topics[name]),
    };
  }
  if (op === "list" && cfg) {
    const { type, topic, ...rest } = p;
    p = {
      ...rest,
      typeId: type && cfg.categoryIds.types[type],
      topicId: topic && cfg.categoryIds.topics[topic],
    };
  }
  let file = p instanceof FormData;
  let r = await fetch("/api/" + op, {
    method: "POST",
    headers: {
      "X-CSRFToken": document.cookie.split("csrftoken=")[1]?.split(";")[0],
      ...(file ? {} : { "Content-Type": "application/json" }),
    },
    body: file ? p : JSON.stringify(p),
  });
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error ||
        "Cannot save. Check the library connection.",
    );
  return op === "backup" ? r.blob() : r.json();
}
let filters = { page: 0, status: "archive", q: "" },
  cfg,
  library,
  editing = false,
  serial = 0,
  editors = [],
  active,
  dirty = false,
  pending = 0;
const title = (a) =>
  a.title ||
  [a.author, a.handle].filter(Boolean).join(" · ") ||
  "SNS post #" + a.id;
const path = (a) => "/articles/" + a.id + "/";
function header() {
  $("header").innerHTML =
    '<div><a class="brand" href="/"><b>' +
    icon(Layers) +
    '</b>BENTEN-1221</a><span class="library">' +
    icon(Folder) +
    h(library) +
    "</span><aside></aside>" +
    (editing
      ? ""
      : btn("manage", "Settings", Settings2, "plain") +
        btn("backup", "Backup", Download, "plain") +
        btn("new", "New article", Plus, "primary")) +
    "</div>";
  if (editing) return;
  $("#new").onclick = () =>
    edit({
      type: cfg.types.find((t) => t !== "SNS") ?? "SNS",
      title: "",
      translated: "",
      author: "",
      handle: "",
      lang: "EN",
      source: "",
      url: "",
      date: "",
      primary: "",
      extra: [],
      body: "",
      translation: "",
      status: "draft",
      comments: [],
      toc: "Auto",
      progress: "Untranslated",
    });
  $("#manage").onclick = () => manage("types");
  $("#backup").onclick = async () => {
    toast("Preparing backup…");
    let a = document.createElement("a");
    a.href = URL.createObjectURL(await api("backup"));
    a.download = "BENTEN-" + new Date().toISOString().slice(0, 10) + ".zip";
    a.click();
    toast("Backup prepared");
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
}
function bindOrdering(kind) {
  const rows = all("dialog .setting");
  const first = kind === "types" ? 1 : 0;
  async function move(from, to) {
    if (to < first || to >= rows.length || from === to) return;
    const order = [...cfg[kind]];
    order.splice(to, 0, order.splice(from, 1)[0]);
    const scroll = modal.scrollTop;
    const input = $("dialog input").value;
    modal.inert = true;
    try {
      cfg = await api("config", { kind, order });
      if (!modal.open) return;
      manage(kind);
      $("dialog input").value = input;
      modal.scrollTop = scroll;
    } catch (error) {
      alert(error.message);
      return;
    } finally {
      modal.inert = false;
    }
    modal.querySelector(`[data-move="${to}"]`).focus();
  }
  rows.forEach((row, from) => {
    const grip = row.querySelector("[data-move]");
    if (!grip) return;
    grip.onkeydown = (event) => {
      if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      move(from, from + (event.key === "ArrowUp" ? -1 : 1));
    };
    grip.onpointerdown = (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      grip.setPointerCapture(event.pointerId);
      row.classList.add("moving");
      let to = from;
      grip.onpointermove = ({ clientY }) => {
        const box = modal.getBoundingClientRect();
        if (clientY < box.top + 32) modal.scrollTop -= 16;
        if (clientY > box.bottom - 32) modal.scrollTop += 16;
        rows[to].classList.remove("before", "after");
        to = rows.findIndex((item) => item.getBoundingClientRect().bottom > clientY);
        to = to < 0 ? rows.length - 1 : Math.max(first, to);
        if (to !== from) rows[to].classList.add(to < from ? "before" : "after");
      };
      grip.onlostpointercapture = () => {
        grip.onpointermove = grip.onpointerup = null;
        row.classList.remove("moving");
        rows[to].classList.remove("before", "after");
      };
      grip.onpointerup = () => move(from, to);
    };
  });
}

function manage(k) {
  modal.innerHTML =
    '<div class="row"><h2>Settings</h2><aside></aside>' +
    btn("close", "", X) +
    '</div><div class="row">' +
    ["types", "topics", "sources"]
      .map((v) =>
        btn(
          v,
          { topics: "TOPIC", types: "TYPE", sources: "SOURCE" }[v],
          null,
          k === v ? "selected" : "",
        ),
      )
      .join("") +
    '</div><form><input required placeholder="New ' +
    k.slice(0, -1) +
    '"><button class="primary">Add</button></form>' +
    cfg[k].map((name, i) => {
      const fixed = k === "types" && name === "SNS";
      const action = (key, label, glyph) =>
        `<button type="button" data-${key}="${i}" title="${label}" aria-label="${label} ${h(name)}">${icon(glyph)}</button>`;
      return `<section class="setting">
        ${fixed ? '<span title="Fixed">' + icon(LockKeyhole) + '</span>' : action("move", "Drag or use arrow keys to move", GripVertical)}
        <span class="setting-name">${h(name)}</span>
        ${fixed ? "<small>Built-in</small>" : action("rename", "Rename", Pencil) + action("remove", "Remove", Trash2)}
      </section>`;
    }).join("");
  bindOrdering(k);
  modal.showModal();
  $("#close").onclick = () => modal.close();
  $("#topics").onclick = () => manage("topics");
  $("#types").onclick = () => manage("types");
  $("#sources").onclick = () => manage("sources");
  async function change(old, n) {
    if (n === null) return;
    cfg = await api("config", { kind: k, old, new: n });
    manage(k);
  }
  $("dialog form").onsubmit = (e) => {
    e.preventDefault();
    change("", $("dialog input").value);
  };
  all("[data-rename]").forEach(
    (b) =>
      (b.onclick = () => {
        let s = cfg[k][b.dataset.rename];
        change(
          s,
          prompt(
            k === "sources"
              ? "Rename shortcut only"
              : "Rename across all articles",
            s,
          ),
        );
      }),
  );
  all("[data-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        let s = cfg[k][b.dataset.remove];
        if (confirm("Remove " + s + "?")) change(s, "");
      }),
  );
  modal.onclose = () => location.reload();
}
function archive(initial) {
  window.onscroll = null;
  history.replaceState({}, "", "/");
  editing = false;
  header();
  main.innerHTML =
    '<div class="hero"><div><small>PERSONAL CLIPPINGS</small><h1 id="heading"></h1></div><img src="/static/files.svg" alt=""></div><div class="tabs row">' +
    ["archive", "draft", "trash"]
      .map((s, i) =>
        btn(
          s,
          ["Archive", "Drafts", "Trash"][i] + " <small></small>",
          [Archive, FilePenLine, Trash2][i],
          "plain",
        ),
      )
      .join("") +
    '</div><div class="row bar"><label class="search">' +
    icon(Search) +
    '<input id="q" placeholder="Search titles and topics…" type="search" value="' +
    h(filters.q) +
    '"></label>' +
    [
      ["topic", "All topics", cfg.topics],
      ["type", "All types", cfg.types],
      ["lang", "Languages", Object.keys(langs)],
      ["sort", "Sort", ["Added", "Published"]],
    ]
      .map(
        ([k, s, list]) =>
          '<select aria-label="' +
          s +
          '" id="' +
          k +
          '">' +
          (k === "sort" ? "" : '<option value="">' + s + "</option>") +
          opt(list, filters[k]) +
          "</select>",
      )
      .join("") +
    '</div><div id="results"></div>';
  for (let s of ["archive", "draft", "trash"])
    $("#" + s).onclick = () => {
      filters.status = s;
      filters.page = 0;
      results();
    };
  for (let k of ["q", "topic", "type", "lang", "sort"])
    $("#" + k).oninput = (e) => {
      filters[k] = e.target.value;
      filters.page = 0;
      results();
    };
  results(initial);
}
async function results(initial) {
  let seq = ++serial,
    d = initial ?? (await api("list", filters));
  if (seq !== serial || !$("#results")) return;
  for (let s in d.counts) {
    $("#" + s + " small").textContent = d.counts[s];
    $("#" + s).classList.toggle("current", filters.status === s);
  }
  $("#heading").textContent = {
    archive: "Archive",
    draft: "Drafts",
    trash: "Trash",
  }[filters.status];
  $("#results").innerHTML =
    '<div class="sheet"><div class="grid labels"><span>Type</span><span>TAG</span><span>Title</span><span>Source</span><span>Published</span><span>Added</span><span>Lang</span></div>' +
    d.rows
      .map(
        (a) =>
          '<a href="' +
          path(a) +
          '" class="grid ' +
          (a.pin ? "pinned" : "") +
          '">' +
          emoji(a.type) +
          '<span><em title="' +
          h(a.primary || "—") +
          '">' +
          h(a.primary || "—") +
          "</em></span>" +
          '<strong lang="' +
          langs[a.lang] +
          '">' +
          (a.pin ? icon(Pin) : "") +
          h(title(a)) +
          "</strong><span>" +
          h(a.source || "—") +
          "</span><time>" +
          (a.date || "—") +
          '</time><time class="added">' +
          (a.created ? addedDate.format(new Date(a.created)) : "—") +
          "</time><small>" +
          a.lang +
          "</small></a>",
      )
      .join("") +
    (d.rows.length
      ? ""
      : '<div class="empty">' +
        icon(d.counts[filters.status] ? Search : Newspaper) +
        "<h2>" +
        (d.counts[filters.status]
          ? "No matches"
          : {
              archive: "Your archive is empty",
              draft: "No drafts",
              trash: "Trash is empty",
            }[filters.status]) +
        "</h2>" +
        (filters.status === "archive" && !d.counts.archive
          ? "<p>Save your first article, interview or post.</p>" +
            btn("first", "New article", Plus, "primary")
          : "") +
        "</div>") +
    '</div><footer class="row"><small>' +
    d.total +
    " RESULTS</small><aside></aside>" +
    btn("prev", "", ArrowLeft) +
    "<small>" +
    (filters.page + 1) +
    " / " +
    Math.max(1, Math.ceil(d.total / 40)) +
    "</small>" +
    btn("next", "", ArrowRight) +
    "</footer>";
  if ($("#first")) $("#first").onclick = () => $("#new").click();
  $("#prev").disabled = !filters.page;
  $("#next").disabled = (filters.page + 1) * 40 >= d.total;
  for (let k of ["prev", "next"])
    $("#" + k).onclick = () => {
      filters.page += k === "next" ? 1 : -1;
      results();
      scrollTo(0, 0);
    };
  all(".sheet a").forEach(
    (b) =>
      (b.onclick = async (e) => {
        if (e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        history.replaceState({}, "", b.href);
        read(await api("get", { id: +location.pathname.split("/")[2] }));
      }),
  );
}
const tags = (a) =>
  [a.primary, ...a.extra]
    .filter(Boolean)
    .map((t) => "<em>" + h(t) + "</em>")
    .join(" ");
function read(a, tr = false, anchor = "") {
  window.onscroll = null;
  editing = false;
  header();
  scrollTo(0, 0);
  history.replaceState({}, "", path(a));
  const trash = a.status === "trash",
    lang = tr ? "zh-CN" : langs[a.lang];
  main.innerHTML =
    '<div class="row actions">' +
    btn("back", "Archive", ArrowLeft, "plain") +
    "<aside></aside>" +
    (trash
      ? btn("restore", "Restore", Undo) +
        btn("del", "Delete permanently", Trash2)
      : btn("pin", a.pin ? "Unpin" : "Pin", Pin) +
        btn("trash", "Trash", Trash2) +
        btn("edit", "Edit", FilePenLine, "primary")) +
    '</div><div class="reading"><article lang="' +
    lang +
    '"><div class="row">' +
    emoji(a.type) +
    "<small>" +
    h(a.type.toUpperCase()) +
    " / " +
    a.lang +
    " · #" +
    a.id +
    "</small><aside></aside>" +
    ((a.translation && a.translation !== "<p></p>") || a.translated
      ? btn("switch", tr ? "Original" : "Translation", BookOpen)
      : "") +
    "</div><h1>" +
    h(tr ? a.translated || title(a) : title(a)) +
    '</h1><p class="by">' +
    [
      a.title || a.type !== "SNS" ? a.author : "",
      a.type === "SNS" && a.title ? a.handle : "",
      a.source,
      a.date,
    ]
      .filter(Boolean)
      .map(h)
      .join(" · ") +
    " " +
    (a.url
      ? '<a href="' +
        h(a.url) +
        '" target="_blank" rel="noopener noreferrer">' +
        icon(ExternalLink) +
        " Source</a>"
      : "") +
    "</p>" +
    tags(a) +
    (a.cover ? '<img class="cover" src="' + h(a.cover) + '">' : "") +
    '<div class="prose">' +
    (tr ? a.translation : a.body) +
    '</div><section class="comments"><h2>Comments (' +
    a.comments.length +
    ")</h2>" +
    a.comments
      .map(
        (c, i) =>
          "<section><small>" +
          stamp(c.created) +
          (c.edited ? " · Edited " + stamp(c.edited) : "") +
          "</small><p>" +
          h(c.text) +
          "</p>" +
          (trash
            ? ""
            : '<button data-i="' +
              i +
              '">Edit</button> <button data-del="' +
              i +
              '">Delete</button>') +
          "</section>",
      )
      .join("") +
    (trash
      ? ""
      : '<textarea placeholder="Write a private comment…"></textarea>' +
        btn("post", "Post comment", null, "primary")) +
    "</section></article><nav></nav></div>";
  let heads = all(".prose :is(h2,h3,h4,h5,h6)");
  if (a.toc !== "Off" && heads.length >= (a.toc === "Always" ? 1 : 2)) {
    $("nav").innerHTML =
      "<details open><summary>Contents</summary>" +
      heads
        .map((el, i) => {
          el.id = "section-" + i;
          return (
            '<a style="padding-left:' +
            (+el.tagName[1] - 2) * 12 +
            'px" href="#' +
            el.id +
            '">' +
            h(el.textContent) +
            "</a>"
          );
        })
        .join("") +
      "</details>";
    const links = all("nav a");
    function jump(i, animate) {
      // Native hash navigation triggers the global popstate reload.
      history.replaceState({}, "", links[i].hash);
      // Leave enough room for late headings to reach the same top margin.
      const reading = $(".reading");
      const top = heads[i].getBoundingClientRect().top + scrollY;
      const margin = parseFloat(getComputedStyle(heads[i]).scrollMarginTop);
      const extra = Math.ceil(top - margin + innerHeight - document.documentElement.scrollHeight);
      if (extra > 0) reading.style.paddingBottom = (parseFloat(getComputedStyle(reading).paddingBottom) + extra) + "px";
      heads[i].scrollIntoView({
        behavior: animate && !matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "instant",
      });
    }
    links.forEach((link, i) => {
      link.onclick = (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        jump(i, true);
      };
      if (link.hash === anchor) jump(i, false);
    });
    window.onscroll = () => {
      const idx = Math.max(
        0,
        heads.findLastIndex((el) => el.getBoundingClientRect().top < 110),
      );
      links.forEach((el, i) => el.classList.toggle("highlight", i === idx));
    };
    window.onscroll();
  }
  $("#back").onclick = () => archive();
  if ($("#switch")) $("#switch").onclick = () => read(a, !tr);
  async function update(p) {
    read(await api("save", { ...a, ...p }), tr);
  }
  if (trash) {
    $("#restore").onclick = () => update({ status: a.before || "draft" });
    $("#del").onclick = async () => {
      if (confirm("Permanently delete this article and comments?")) {
        await api("delete", a);
        archive();
      }
    };
    return;
  }
  $("#pin").onclick = () =>
    update({ pin: a.pin ? "" : new Date().toISOString() });
  $("#trash").onclick = async () => {
    await api("save", { ...a, status: "trash", before: a.status });
    archive();
  };
  $("#edit").onclick = () => edit(a, tr);
  let index = -1;
  async function comment(i, text) {
    let y = scrollY;
    read(
      await api("comment", { id: a.id, revision: a.revision, index: i, text }),
      tr,
    );
    scrollTo(0, y);
  }
  $("#post").onclick = () => {
    let s = $("textarea").value.trim();
    if (s) comment(index, s);
  };
  all("[data-i]").forEach(
    (b) =>
      (b.onclick = () => {
        index = +b.dataset.i;
        $("textarea").value = a.comments[index].text;
        $("textarea").focus();
        $("#post").textContent = "Save comment";
      }),
  );
  all("[data-del]").forEach(
    (b) =>
      (b.onclick = () => {
        if (confirm("Delete comment?")) comment(+b.dataset.del, "");
      }),
  );
}
function extra(name, content, inline = true) {
  return Node.create({
    name,
    group: inline ? "inline" : "block",
    inline,
    content,
    parseHTML: () => [{ tag: name }],
    renderHTML: () => [name, {}, 0],
  });
}
async function upload(file) {
  let f = new FormData();
  f.append("file", file);
  return (await api("upload", f)).src;
}
function edit(a, tr = false) {
  window.onscroll = null;
  editing = true;
  header();
  scrollTo(0, 0);
  let timer,
    busy,
    changed = 0,
    done = 0,
    duplicateTimer,
    failures = [];
  const field = (k, label, list) =>
    "<label>" +
    label +
    (list
      ? '<select id="' + k + '">' + opt(list, a[k]) + "</select>"
      : '<input id="' +
        k +
        '" type="' +
        (k === "date" ? "date" : "text") +
        '" value="' +
        h(a[k]) +
        '">') +
    "</label>";
  let common = cfg.sources.includes(a.source);
  main.innerHTML =
    '<div class="row actions">' +
    btn("leave", "Back", ArrowLeft, "plain") +
    '<aside></aside><small id="state">' +
    (a.id ? "Saved" : "New draft") +
    "</small>" +
    btn(
      "finish",
      a.status === "draft" ? "Add to archive" : "Done",
      Save,
      "primary",
    ) +
    '</div><div class="compose"><div class="paper"><div class="row">' +
    btn("original", "Original") +
    btn("trans", "Translation") +
    '</div><div id="titlebox">' +
    field("title", "Original title") +
    '</div><div id="trbox">' +
    field("translated", "Translated title") +
    '</div><div id="toolbar"></div><div id="body" class="prose"></div><div id="translation" class="prose" lang="zh-CN"></div><div id="images"></div><input id="file" type="file" accept="image/*" hidden></div><section class="meta"><h2>Details</h2><div class="pair">' +
    field("type", "Type", cfg.types) +
    field("lang", "Language", Object.keys(langs)) +
    "</div>" +
    field("url", "Original URL") +
    '<div id="dup"></div><label>Source<select id="pick"><option value="">Select source</option>' +
    opt(
      [...cfg.sources, "Other"],
      common ? a.source : a.source ? "Other" : "",
    ) +
    "</select></label>" +
    field("source", "Other source") +
    field("author", "Author(s)") +
    field("handle", "Account handle") +
    field("date", "Published") +
    '<label>Primary topic<select id="primary"><option value="">Choose a topic</option>' +
    opt(cfg.topics, a.primary) +
    '</select></label><div id="extra"></div>' +
    btn("addtopic", "New topic", Plus) +
    field("progress", "Translation status", [
      "Untranslated",
      "In Progress",
      "Translated",
      "Reviewed",
      "Not Required",
    ]) +
    field("toc", "Table of contents", ["Auto", "Always", "Off"]) +
    '<label>Cover image<input id="cover" type="file" accept="image/*"></label><div id="thumb"></div></section></div>';
  function status(s) {
    $("#state").textContent = s;
  }
  function change() {
    dirty = true;
    changed++;
    status("Unsaved");
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch((e) => toast(e.message)), 1050);
  }
  async function flush() {
    clearTimeout(timer);
    if (busy) await busy;
    if (done === changed) return;
    const n = changed;
    status("Saving…");
    busy = api("save", a)
      .then((r) => {
        for (let k of ["id", "revision", "created", "updated"]) a[k] = r[k];
        done = n;
        dirty = n !== changed;
        status(dirty ? "Unsaved" : "Saved");
      })
      .catch((e) => {
        status("Save failed");
        throw e;
      })
      .finally(() => (busy = null));
    await busy;
  }
  async function exit(finish) {
    if (pending) return toast("Wait for image processing to finish.");
    if (!finish && !changed && !a.id) return archive();
    if (finish && $("#finish").disabled) return;
    if (finish) {
      a.status = "archive";
      change();
    }
    try {
      await flush();
      if (dirty) await flush();
    } catch (e) {
      if ($("#finish").textContent.includes("Add")) {
        a.status = "draft";
        if (finish) change();
      }
      throw e;
    }
    if (pending || dirty) return;
    editors.forEach((e) => e.destroy());
    clearTimeout(timer);
    clearTimeout(duplicateTimer);
    if (finish || a.status === "archive")
      read(await api("get", { id: a.id }), tr);
    else {
      filters.status = "draft";
      archive();
    }
  }
  let exiting = false;
  async function go(f) {
    if (exiting) return;
    exiting = true;
    try {
      await exit(f);
    } finally {
      exiting = false;
    }
  }
  $("#leave").onclick = () => go(false);
  $("#finish").onclick = () => go(true);
  function more() {
    $("#extra").innerHTML =
      "Additional topics<div>" +
      cfg.topics
        .filter((t) => t !== a.primary)
        .map(
          (t) =>
            '<label><input type="checkbox" value="' +
            h(t) +
            '" ' +
            (a.extra.includes(t) ? "checked" : "") +
            ">" +
            h(t) +
            "</label>",
        )
        .join("") +
      "</div>";
    all("#extra input").forEach(
      (e) =>
        (e.onchange = () => {
          a.extra = all("#extra input:checked").map((el) => el.value);
          change();
        }),
    );
  }
  $("#addtopic").onclick = async () => {
    let s = prompt("New topic")?.trim();
    if (!s) return;
    cfg = await api("config", { kind: "topics", old: "", new: s });
    if (!a.primary) a.primary = s;
    else a.extra.push(s);
    $("#primary").innerHTML =
      '<option value="">Choose a topic</option>' + opt(cfg.topics, a.primary);
    more();
    change();
  };
  function sync() {
    $("#handle").parentElement.hidden = a.type !== "SNS";
    $("#source").parentElement.hidden = $("#pick").value !== "Other";
    $("#body").lang = langs[a.lang];
    $("#title").lang = langs[a.lang];
    $("#translated").lang = "zh-CN";
    $("#title").placeholder =
      a.type === "SNS" ? "Optional for SNS" : "Article title";
  }
  function duplicate() {
    clearTimeout(duplicateTimer);
    duplicateTimer = setTimeout(async () => {
      let d = a.url ? await api("duplicate", { url: a.url, id: a.id }) : {};
      if ($("#dup"))
        $("#dup").innerHTML = d.id
          ? '<a target="_blank" href="/articles/' +
            d.id +
            '/">URL already saved · #' +
            d.id +
            "</a>"
          : "";
    }, 400);
  }
  for (let k of [
    "title",
    "translated",
    "type",
    "author",
    "handle",
    "lang",
    "url",
    "pick",
    "source",
    "primary",
    "date",
    "progress",
    "toc",
  ])
    $("#" + k).oninput = (e) => {
      if (k === "pick")
        a.source = $("#source").value =
          e.target.value === "Other" ? "" : e.target.value;
      else a[k] = e.target.value;
      if (k === "primary") {
        a.extra = a.extra.filter((t) => t !== a.primary);
        more();
      }
      if (k === "url") duplicate();
      if (k === "type" && a.type !== "SNS") a.handle = $("#handle").value = "";
      sync();
      change();
    };
  sync();
  more();
  duplicate();
  function thumb() {
    $("#thumb").innerHTML = a.cover
      ? '<img src="' + h(a.cover) + '">' + btn("clear", "Remove cover")
      : "";
    if (a.cover)
      $("#clear").onclick = () => {
        a.cover = "";
        thumb();
        change();
      };
  }
  thumb();
  async function process(fn) {
    pending++;
    report();
    try {
      await fn();
    } catch (e) {
      failures.push(e.message);
      toast(e.message);
    } finally {
      pending--;
      report();
    }
  }
  function report() {
    $("#images").textContent =
      (pending ? "Saving images… " : "") +
      failures.map((x) => "Image not saved. Insert manually. " + x).join(" ");
  }
  $("#cover").onchange = (e) =>
    process(async () => {
      a.cover = await upload(e.target.files[0]);
      thumb();
      change();
    });
  function insert(ed, file) {
    process(async () =>
      ed
        .chain()
        .focus()
        .setImage({ src: await upload(file) })
        .run(),
    );
  }
  $("#file").onchange = (e) => {
    if (e.target.files[0]) insert(active, e.target.files[0]);
    e.target.value = "";
  };
  function paste(ed, html) {
    let fragment = DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      FORBID_TAGS: ["style", "script", "iframe", "form", "svg", "source"],
      FORBID_ATTR: ["srcset"],
    });
    // Drop images before inserting HTML, including local and embedded images.
    fragment.querySelectorAll("img, picture").forEach((image) => {
      const block = image.closest("p, figure");
      image.remove();
      if (block && !block.textContent.trim() && !block.querySelector("hr, table"))
        block.remove();
    });
    if (!fragment.textContent.trim() && !fragment.querySelector("hr, table")) return;
    fragment.querySelectorAll("span").forEach((s) => {
      let v = s.style;
      if (v.fontWeight === "bold" || +v.fontWeight >= 600)
        s.innerHTML = "<strong>" + s.innerHTML + "</strong>";
      if (v.fontStyle === "italic")
        s.innerHTML = "<em>" + s.innerHTML + "</em>";
    });
    fragment.querySelectorAll("h1").forEach((el) => {
      let n = document.createElement("h2");
      n.innerHTML = el.innerHTML;
      el.replaceWith(n);
    });
    fragment.querySelectorAll("nav,[role=doc-toc]").forEach((el) => {
      if (
        fragment.querySelector("h2,h3,h4,h5,h6") &&
        el.querySelector('a[href*="#"]') &&
        confirm(
          "Remove the copied navigation list? BENTEN builds contents from headings.",
        )
      )
        el.remove();
    });
    fragment.querySelectorAll("*").forEach((el) => {
      for (let attr of [...el.attributes])
        if (
          !["href", "title", "colspan", "rowspan"].includes(attr.name)
        )
          el.removeAttribute(attr.name);
    });
    let wrap = document.createElement("div");
    wrap.append(fragment);
    ed.commands.insertContent(wrap.innerHTML);
  }
  editors = ["body", "translation"].map((k) => {
    let ed = new Editor({
      element: $("#" + k),
      extensions: [
        StarterKit.configure({
          link: { openOnClick: false },
          heading: { levels: [2, 3, 4, 5, 6] },
        }),
        Image.configure({ allowBase64: true }),
        TableKit,
        Superscript,
        Subscript,
        extra("ruby", "inline*"),
        extra("rt", "text*"),
        extra("rp", "text*"),
        extra("figcaption", "inline*", false),
      ],
      content: a[k],
      onUpdate: ({ editor }) => {
        a[k] = editor.getHTML();
        change();
      },
      editorProps: {
        handlePaste(view, event) {
          let d = event.clipboardData,
            html = d.getData("text/html");
          if (html) {
            paste(ed, html);
            return true;
          }
          if (d.files.length && !d.getData("text/plain")) {
            for (let f of d.files) insert(ed, f);
            return true;
          }
          return false;
        },
        handleDrop(view, event) {
          if (event.dataTransfer.files.length) {
            for (let f of event.dataTransfer.files) insert(ed, f);
            return true;
          }
          return false;
        },
      },
    });
    return ed;
  });
  function show(t) {
    tr = t;
    active = editors[+t];
    $("#body").hidden = $("#titlebox").hidden = t;
    $("#translation").hidden = $("#trbox").hidden = !t;
    $("#original").classList.toggle("selected", !t);
    $("#trans").classList.toggle("selected", t);
  }
  $("#original").onclick = () => show(false);
  $("#trans").onclick = () => show(true);
  show(!!tr);
  let controls = [
    [Bold, "toggleBold"],
    [Italic, "toggleItalic"],
    [Quote, "toggleBlockquote"],
    [List, "toggleBulletList"],
    [ListOrdered, "toggleOrderedList"],
    [Link2, "Link"],
    [Images, "Image"],
    [Minus, "setHorizontalRule"],
    [Undo, "undo"],
    [Redo, "redo"],
  ];
  $("#toolbar").innerHTML =
    '<select aria-label="Text style"><option>Paragraph</option>' +
    [2, 3, 4, 5, 6].map((x) => "<option>H" + x + "</option>").join("") +
    "</select>" +
    controls
      .map(([i, t]) => '<button title="' + t + '">' + icon(i) + "</button>")
      .join("");
  let format = document.createElement("select");
  format.setAttribute("aria-label", "More formatting");
  format.innerHTML = opt([
    "More",
    "Underline",
    "Strike",
    "Superscript",
    "Subscript",
    "Code",
    "Code block",
    "Clear formatting",
  ]);
  $("#toolbar").append(format);
  format.onchange = () => {
    let i = format.selectedIndex;
    format.selectedIndex = 0;
    let c = active.chain().focus();
    if (i === 7) c.unsetAllMarks().clearNodes().run();
    else if (i)
      c[
        [
          "",
          "toggleUnderline",
          "toggleStrike",
          "toggleSuperscript",
          "toggleSubscript",
          "toggleCode",
          "toggleCodeBlock",
        ][i]
      ]().run();
  };
  $("#toolbar select").onchange = (e) => {
    let n = +e.target.value[1],
      c = active.chain().focus();
    (n ? c.setHeading({ level: n }) : c.setParagraph()).run();
    e.target.selectedIndex = 0;
  };
  all("#toolbar button").forEach(
    (b, i) =>
      (b.onclick = () => {
        let k = controls[i][1],
          c = active.chain().focus();
        if (k === "Image") return $("#file").click();
        if (k === "Link") {
          let href = prompt(
            "Link URL",
            active.getAttributes("link").href || "https://",
          );
          if (href === null) return;
          return (href ? c.setLink({ href }) : c.unsetLink()).run();
        }
        c[k]().run();
      }),
  );
}
window.onbeforeunload = (e) => {
  if (dirty || pending) {
    e.preventDefault();
    e.returnValue = "";
  }
};
window.onpopstate = () => {
  if (!editing) location.reload();
};
async function start() {
  const id = +location.pathname.split("/")[2];
  const d = id ? await api("get", { id, initial: true }) : await api("list", filters);
  cfg = d.config;
  library = d.library;
  if (id) read(d.article, false, location.hash);
  else archive(d);
}
start();
