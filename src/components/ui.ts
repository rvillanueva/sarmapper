// Shared class names so dialogs, buttons and inputs look the same everywhere.

export const backdropClass =
  "fixed inset-0 bg-ink/25 backdrop-blur-[2px] z-100 transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

export const modalPanelBase =
  "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-101 bg-white rounded-xl shadow-[0_24px_48px_-12px_rgba(26,24,22,0.25),0_0_0_1px_var(--plk-rule-med)] w-[calc(100vw-2rem)] max-h-[85vh] overflow-y-auto p-6 transition-[opacity,scale] duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.98]";

export const modalTitleClass =
  "text-[17px] font-semibold text-ink m-0 leading-tight tracking-[-0.01em]";

export const modalDescriptionClass =
  "mt-1 mb-0 text-[13px] text-slate-warm leading-relaxed";

export const closeButtonClass =
  "-mr-1.5 -mt-1 p-1.5 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors";

export const sectionLabelClass =
  "text-[12px] font-medium text-slate-warm";

const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed";

export const primaryButtonClass = `${buttonBase} bg-ink text-white hover:bg-charcoal px-3.5 py-2`;

export const secondaryButtonClass = `${buttonBase} bg-white text-charcoal border border-rule-strong hover:bg-snow hover:border-aluminum px-3 py-1.5`;

export const ghostButtonClass = `${buttonBase} text-slate-warm hover:text-ink hover:bg-silver-light px-3 py-1.5`;

export const inputClass =
  "w-full rounded-md border border-rule-strong bg-white px-3 py-2 text-[14px] text-ink outline-none focus-visible:outline-none transition-[border-color,box-shadow] placeholder:text-warm-gray focus:border-charcoal focus:ring-3 focus:ring-ink/8";
