import React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
const variants = cva("btn", {
  variants: {
    variant: { primary: "primary", outline: "outline", ghost: "ghost" },
  },
  defaultVariants: { variant: "outline" },
});
export function Button({
  asChild = false,
  variant,
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  asChild?: boolean;
  variant?: "primary" | "outline" | "ghost";
}) {
  const C = asChild ? Slot : "button";
  return <C className={variants({ variant, className })} {...props} />;
}
