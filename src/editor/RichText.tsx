import { useRef, useMemo } from "react";
import {
  EditorContent,
  useEditor,
  useEditorState,
  Node,
  type Editor,
  type JSONContent,
} from "@tiptap/react";
import { type EditorEvents } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import Superscript from "@tiptap/extension-superscript";
import Subscript from "@tiptap/extension-subscript";
import {
  Bold,
  Italic,
  Quote,
  List,
  ListOrdered,
  Link2,
  Images,
  Minus,
  Underline,
  Strikethrough,
  Superscript as SupIcon,
  Subscript as SubIcon,
  Ellipsis,
  type LucideIcon,
} from "lucide-react";
import { Menu } from "@/components/retroui/Menu";
import { Button, Pick, Tip, useDialog } from "../ui";
import { content, pasted } from "../content";
import { media } from "../api";
import { report } from "../components/WarningDismiss";
function extra(name: string, content: string, inline = true) {
  return Node.create({
    name,
    group: inline ? "inline" : "block",
    inline,
    content,
    parseHTML: () => [{ tag: name }],
    renderHTML: () => [name, {}, 0],
  });
}
const extensions = [
  StarterKit.configure({
    link: { openOnClick: false },
    heading: { levels: [2, 3, 4, 5, 6] },
  }),
  Image.extend({
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("img");
        dom.src = media(node.attrs.src);
        dom.alt = node.attrs.alt ?? "";
        return { dom };
      };
    },
  }),
  TableKit,
  Superscript,
  Subscript,
  extra("ruby", "inline*"),
  extra("rt", "text*"),
  extra("rp", "text*"),
  extra("figure", "block+", false),
  extra("figcaption", "inline*", false),
];
const more = {
  Code: "toggleCode",
  "Code block": "toggleCodeBlock",
} as const;
function Toolbar({ ed, insert }: { ed: Editor; insert: (f: File) => void }) {
  const { ask, dialog } = useDialog();
  const file = useRef<HTMLInputElement>(null);
  const style = useEditorState({
    editor: ed,
    selector: ({ editor }) => editor.getAttributes("heading").level,
  });
  const chain = () => ed.chain().focus();
  const controls: [LucideIcon, string, () => void][] = [
    [Bold, "Bold", () => chain().toggleBold().run()],
    [Italic, "Italic", () => chain().toggleItalic().run()],
    [Underline, "Underline", () => chain().toggleUnderline().run()],
    [Strikethrough, "Strikethrough", () => chain().toggleStrike().run()],
    [SupIcon, "Superscript", () => chain().toggleSuperscript().run()],
    [SubIcon, "Subscript", () => chain().toggleSubscript().run()],
    [Quote, "Quote", () => chain().toggleBlockquote().run()],
    [List, "Bullet list", () => chain().toggleBulletList().run()],
    [ListOrdered, "Ordered list", () => chain().toggleOrderedList().run()],
    [
      Link2,
      "Link",
      () =>
        ask({
          title: "Link URL",
          initial: ed.getAttributes("link").href || "https://",
          action: "Apply",
          submit: (href) => {
            if (href && !/^(https?:\/\/|mailto:)/i.test(href))
              throw Error("Use http, https or mailto.");
            if (href) chain().setLink({ href }).run();
            else chain().unsetLink().run();
          },
        }),
    ],
    [Images, "Insert image", () => file.current?.click()],
    [Minus, "Horizontal rule", () => chain().setHorizontalRule().run()],
  ];
  return (
    <div className="toolbar row" role="toolbar" aria-label="Formatting">
      <div className="w-28">
        <Pick
          name="Text style"
          value={style ? "H" + style : "Para."}
          options={["Para.", "H2", "H3", "H4", "H5", "H6"]}
          change={(s) =>
            s === "Para."
              ? chain().setParagraph().run()
              : chain()
                  .setHeading({ level: Number(s[1]) as 2 | 3 | 4 | 5 | 6 })
                  .run()
          }
        />
      </div>
      {controls.map(([Icon, name, click]) => (
        <Tip key={name} text={name}>
          <Button
            size="icon"
            variant="ghost"
            aria-label={name}
            onMouseDown={(e) => e.preventDefault()}
            onClick={click}
          >
            <Icon />
          </Button>
        </Tip>
      ))}
      <Menu>
        <Menu.Trigger
          render={
            <Button
              variant="outline"
              size="icon"
              aria-label="More formatting"
            />
          }
        >
          <Ellipsis />
        </Menu.Trigger>
        <Menu.Content className="static">
          {Object.entries(more).map(([name, cmd]) => (
            <Menu.Item key={name} onClick={() => chain()[cmd]().run()}>
              {name}
            </Menu.Item>
          ))}
          <Menu.Item onClick={() => chain().unsetAllMarks().clearNodes().run()}>
            Clear formatting
          </Menu.Item>
        </Menu.Content>
      </Menu>
      <input
        type="file"
        accept="image/*"
        hidden
        ref={file}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) insert(f);
          e.target.value = "";
        }}
      />
      {dialog}
    </div>
  );
}
export type ImportImage = (
  source: File | string,
) => Promise<string | undefined>;

function clipboardImage(source: string): File | string {
  const embedded = /^data:(image\/[\w.+-]+);base64,([\s\S]+)$/i.exec(source);
  if (!embedded) return source;
  if (embedded[2].length > 26_666_668) throw Error("Image exceeds 20 MB.");
  return new File(
    [Uint8Array.from(atob(embedded[2]), (c) => c.charCodeAt(0))],
    "clipboard-image",
    {
      type: embedded[1],
    },
  );
}

function figure(img: HTMLImageElement) {
  const existing = img.closest("figure");
  if (existing) {
    if (!existing.querySelector(":scope > figcaption"))
      existing.append(document.createElement("figcaption"));
    return;
  }
  const node = document.createElement("figure");
  const paragraph = img.parentElement;
  if (
    paragraph?.tagName === "P" &&
    paragraph.children.length === 1 &&
    !paragraph.textContent?.trim()
  )
    paragraph.replaceWith(node);
  else img.replaceWith(node);
  node.append(img, document.createElement("figcaption"));
}

export function RichText({
  initial,
  lang,
  hidden,
  sns,
  change,
  add,
}: {
  initial: string;
  lang: string;
  hidden: boolean;
  sns: boolean;
  change: (html: string) => void;
  add: ImportImage;
}) {
  const { ask, dialog } = useDialog();
  const current = useRef({ ask, add, change, sns });
  current.current = { ask, add, change, sns };
  async function place(
    build: () => Promise<string | JSONContent[]>,
    replace = false,
  ) {
    if (!editor) return;
    const selection = editor.state.selection;
    let from = replace ? selection.from : selection.to;
    let to = selection.to;
    const track = ({ transaction }: EditorEvents["transaction"]) => {
      from = transaction.mapping.map(from);
      to = transaction.mapping.map(to);
    };
    editor.on("transaction", track);
    try {
      const value = await build();
      if (
        value.length &&
        !editor.isDestroyed &&
        !editor.commands.insertContentAt({ from, to }, value)
      )
        throw Error("Could not insert clipboard content.");
    } catch (err) {
      report(err);
    } finally {
      editor.off("transaction", track);
    }
  }
  const insert = (files: File[]) =>
    void place(async () => {
      const paths = await Promise.all(
        files.map((file) => current.current.add(file)),
      );
      return paths.flatMap((src) =>
        src
          ? [
              {
                type: "figure",
                content: [
                  { type: "image", attrs: { src } },
                  { type: "figcaption" },
                ],
              },
            ]
          : [],
      );
    });
  const initialHTML = useMemo(() => {
    const wrap = content(initial);
    wrap.querySelectorAll("img").forEach(figure);
    return wrap.innerHTML;
  }, [initial]);
  const editor: Editor | null = useEditor({
    extensions,
    content: initialHTML,
    onUpdate: ({ editor }) => current.current.change(editor.getHTML()),
    editorProps: {
      handleDOMEvents: {
        paste(view, event) {
          const d = event.clipboardData;
          if (!d) return false;
          const plain = d.getData("text/plain");
          if (view.state.selection.$from.parent.type.name === "figcaption") {
            event.preventDefault();
            if (plain) {
              const text = view.state.schema.text(
                plain.replace(/\r\n?|\n/g, " "),
              );
              view.dispatch(
                view.state.tr
                  .replaceSelectionWith(text, false)
                  .setMeta("preventAutolink", true)
                  .scrollIntoView(),
              );
            }
            return true;
          }
          const html = d.getData("text/html");
          if (html) {
            event.preventDefault();
            const { wrap, sources } = pasted(html);
            const files = Array.from(d.files).filter((file) =>
              file.type.startsWith("image/"),
            );
            const put = () =>
              void place(async () => {
                const images = Array.from(wrap.querySelectorAll("img"));
                await Promise.all(
                  images.map(async (img, index) => {
                    const source =
                      sources[Number(img.dataset.clipboardImage)] ?? "";
                    img.removeAttribute("data-clipboard-image");
                    let src: string | undefined;
                    try {
                      const local = source.replace(
                        /^(?:clipping:\/\/localhost|https?:\/\/clipping\.localhost)(?=\/media\/)/,
                        "",
                      );
                      if (media(local)) src = local;
                      else {
                        const file =
                          files.length === images.length
                            ? files[index]
                            : undefined;
                        src = await current.current.add(
                          file ?? clipboardImage(source),
                        );
                      }
                    } catch (err) {
                      report("Image not saved. " + String(err));
                    }
                    if (src) {
                      img.setAttribute("src", src);
                      figure(img);
                    } else img.remove();
                  }),
                );
                if (
                  !wrap.textContent?.trim() &&
                  !wrap.querySelector("hr,table,img,br")
                )
                  return "";
                return wrap.innerHTML;
              }, true);
            const nav = Array.from(
              wrap.querySelectorAll("nav,[role=doc-toc]"),
            ).filter((n) => n.querySelector('a[href*="#"]'));
            if (nav.length && wrap.querySelector("h2,h3,h4,h5,h6"))
              current.current.ask({
                title: "Remove the copied contents list?",
                action: "Remove",
                cancel: "Keep",
                onCancel: put,
                submit: () => {
                  nav.forEach((n) => n.remove());
                  put();
                },
              });
            else put();
            return true;
          }
          if (d.files.length && !plain) {
            event.preventDefault();
            insert(Array.from(d.files));
            return true;
          }
          if (current.current.sns && /[\r\n]/.test(plain) && editor) {
            event.preventDefault();
            editor.commands.insertContent(
              plain.split(/\r\n?|\n/).map((line) => ({
                type: "paragraph",
                content: line ? [{ type: "text", text: line }] : [],
              })),
            );
            return true;
          }
          return false;
        },
        drop(view, e) {
          if (!e.dataTransfer?.files.length) return false;
          e.preventDefault();
          const pos = view.posAtCoords({ left: e.clientX, top: e.clientY });
          if (pos) editor?.commands.setTextSelection(pos.pos);
          insert(Array.from(e.dataTransfer.files));
          return true;
        },
      },
    },
  });
  return (
    <div hidden={hidden}>
      {editor && <Toolbar ed={editor} insert={(file) => insert([file])} />}
      <EditorContent
        className={sns ? "prose sns-prose" : "prose"}
        lang={lang}
        editor={editor}
      />
      {dialog}
    </div>
  );
}
