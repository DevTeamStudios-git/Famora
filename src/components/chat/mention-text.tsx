import { splitMentions } from "@/lib/chat/mentions";

/** A message with the names it mentions in bold. */
export function MentionText({ text, names }: { text: string; names: string[] }) {
  return splitMentions(text, names).map((part, index) =>
    part.mention ? (
      <span key={index} className="font-semibold text-primary">
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
}
