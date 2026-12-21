import { useRef, useMemo } from "react";
import {
  EditorContent,
  useEditor,
  useEditorState,
  Node,
  type Editor,
} from "@tiptap/react";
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
  Undo,
  Redo,
  Ellipsis,
  type LucideIcon,
} from "lucide-react";
import { Menu } from "@/components/retroui/Menu";
import { Button, Pick, Tip, useDialog } from "./ui";
import { content, pasted } from "./content";
import { media } from "./model";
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
  Underline: "toggleUnderline",
  Strike: "toggleStrike",
  Superscript: "toggleSuperscript",
  Subscript: "toggleSubscript",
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
    [Undo, "Undo", () => chain().undo().run()],
    [Redo, "Redo", () => chain().redo().run()],
  ];
  return (
    <div className="toolbar row" role="toolbar" aria-label="Formatting">
      <div className="w-36">
        <Pick
          name="Text style"
          value={style ? "H" + style : "Paragraph"}
          options={["Paragraph", "H2", "H3", "H4", "H5", "H6"]}
          change={(s) =>
            s === "Paragraph"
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
export type ImportImage = (file: File, done: (src: string) => void) => void;
export function RichText({
  initial,
  lang,
  hidden,
  change,
  add,
}: {
  initial: string;
  lang: string;
  hidden: boolean;
  change: (html: string) => void;
  add: ImportImage;
}) {
  const { ask, dialog } = useDialog();
  const current = useRef({ ask, add, change });
  current.current = { ask, add, change };
  const insert = (file: File) =>
    current.current.add(file, (src) => {
      if (
        !editor?.commands.insertContentAt(editor.state.selection.to, {
          type: "image",
          attrs: { src },
        })
      )
        throw Error("Could not insert image.");
    });
  const initialHTML = useMemo(() => content(initial).innerHTML, [initial]);
  const editor = useEditor({
    extensions,
    content: initialHTML,
    onUpdate: ({ editor }) => current.current.change(editor.getHTML()),
    editorProps: {
      handleDOMEvents: {
        paste(_, event) {
          const d = event.clipboardData;
          if (!d) return false;
          const html = d.getData("text/html");
          if (html) {
            event.preventDefault();
            const wrap = pasted(html);
            if (!wrap.textContent?.trim() && !wrap.querySelector("hr,table"))
              return true;
            const put = () =>
              editor?.chain().focus().insertContent(wrap.innerHTML).run();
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
          if (d.files.length && !d.getData("text/plain")) {
            event.preventDefault();
            Array.from(d.files).forEach(insert);
            return true;
          }
          return false;
        },
        drop(view, e) {
          if (!e.dataTransfer?.files.length) return false;
          e.preventDefault();
          const pos = view.posAtCoords({ left: e.clientX, top: e.clientY });
          if (pos) editor?.commands.setTextSelection(pos.pos);
          Array.from(e.dataTransfer.files).forEach(insert);
          return true;
        },
      },
    },
  });
  return (
    <div hidden={hidden}>
      {editor && <Toolbar ed={editor} insert={insert} />}
      <EditorContent className="prose" lang={lang} editor={editor} />
      {dialog}
    </div>
  );
}
