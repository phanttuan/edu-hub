import Markdown, { defaultUrlTransform } from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

// Existing questions are plain text. Markdown is enabled explicitly on the first line.
export const QUESTION_MARKDOWN_PREFIX = "[markdown]\n";
export const QUESTION_MARKDOWN_HEADER = /^\[markdown\]\r?\n/i;
const remarkPlugins = [remarkMath];
const rehypePlugins = [rehypeKatex];

export default function QuestionContent({ content, className }: { content: string; className?: string }) {
  if (!QUESTION_MARKDOWN_HEADER.test(content)) {
    return <div className={className}><span className="whitespace-pre-wrap">{content}</span></div>;
  }

  return (
    <div className={className}>
      <Markdown
        skipHtml
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        urlTransform={(url, key) => {
          if (key === "src" && !/^(?:https:\/\/|\/(?!\/))/i.test(url)) return undefined;
          return defaultUrlTransform(url);
        }}
        components={{
          pre: ({ children }) => <pre className="my-2 overflow-x-auto rounded-md bg-slate-100 p-3 font-mono text-sm">{children}</pre>,
          img: ({ src, alt, title }) => src ? (
            // eslint-disable-next-line @next/next/no-img-element -- Teachers can use arbitrary HTTPS image hosts.
            <img src={src} alt={alt ?? ""} title={title} referrerPolicy="no-referrer" className="my-2 max-h-80 max-w-full rounded-md object-contain" />
          ) : null,
        }}
      >
        {content.replace(QUESTION_MARKDOWN_HEADER, "")}
      </Markdown>
    </div>
  );
}
