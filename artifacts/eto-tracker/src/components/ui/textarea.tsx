import * as React from 'react';
import { cn } from '@/lib/utils';

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<'textarea'>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        'flex min-h-[60px] w-full rounded-[5px] border border-[#D5DAD4] bg-[#F7F8F6] px-3 py-2 text-base text-[#111D18] transition-colors placeholder:text-muted-foreground focus-visible:bg-white focus-visible:border-[#00523D] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00523D]/30 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = 'Textarea';

export { Textarea };
