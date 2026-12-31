"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CopyField({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-1.5">
      {label && <div className="text-[11px] font-medium text-white/50">{label}</div>}
      <div className="flex items-start gap-2 rounded-md border border-white/10 bg-black/50 p-2.5">
        <code className="min-w-0 flex-1 break-all font-mono text-[11px] leading-relaxed text-emerald-200/90">
          {value}
        </code>
        <Button type="button" variant="ghost" size="icon" onClick={copy} title="Copy">
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}
