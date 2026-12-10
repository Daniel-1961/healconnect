import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "../lib/cn";

export const buttonVariants = cva(
  "inline-flex max-w-full items-center justify-center gap-2 text-center rounded-control font-semibold transition-colors disabled:pointer-events-none disabled:opacity-disabled select-none",
  {
    variants: {
      variant: {
        primary: "bg-teal text-on-teal hover:bg-teal-dark active:bg-teal-dark",
        secondary: "border border-line bg-surface text-navy hover:bg-teal-soft",
        ghost: "text-navy hover:bg-teal-soft",
        danger: "bg-danger text-on-danger hover:bg-danger/90",
        link: "text-teal underline-offset-4 hover:underline px-0 min-h-0",
      },
      size: {
        sm: "min-h-touch px-3 py-1.5 text-sm",
        md: "min-h-touch px-5 py-2 text-base",
        lg: "min-h-[52px] px-6 py-2.5 text-base",
        icon: "h-11 w-11",
      },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, block, asChild, loading, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, block }), className)}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {asChild ? (
          children
        ) : (
          <>
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {children}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";
