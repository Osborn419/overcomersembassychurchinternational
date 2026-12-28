import Link from "next/link";
import { Notice } from "@/components/ui";

export function SampleTeachingNotice() {
  return (
    <Notice title="Sample teaching" tone="info">
      This lesson and any accompanying assessment demonstrate the Academy. They are not official
      church teaching or material from the Head Pastor. Find published church messages in the{" "}
      <Link href="/sermons" className="link-underline">sermon library</Link>.
    </Notice>
  );
}
