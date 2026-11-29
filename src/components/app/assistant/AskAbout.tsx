"use client";
import type { ComponentProps } from "react";
import { Button, ButtonLink } from "@/components/ui";
import { useMilaEnabled } from "./MilaProvider";
import { mila } from "./store";

/** "Ask about this": with Mila on it opens her beside the page with the question typed; otherwise today's chat link. */
export function AskAbout({ href, question, ...rest }: ComponentProps<typeof ButtonLink> & { question: string }) {
  const on = useMilaEnabled();
  if (!on) return <ButtonLink href={href} {...rest} />;
  const { variant, icon, children, className } = rest;
  return (
    <Button variant={variant} icon={icon === "sparkle" ? "mila" : icon} className={className}
      onClick={() => mila.open({ draft: question })}>{children}</Button>
  );
}
