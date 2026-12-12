import { Menu } from "@base-ui/react/menu";
import { Download } from "lucide-react";
import { useUiStore } from "../store/uiStore";
import { downloadGPX, downloadKML } from "../actions/downloadActions";

const itemClass =
  "flex flex-col items-start w-full px-2.5 py-1.5 rounded-md text-left cursor-pointer outline-none data-[highlighted]:bg-silver-light";

/**
 * The map's export button: downloads the markers, range rings and direction
 * of travel as GPX or KML. Its open state is the "export" modal, so the chat's
 * show_panel tool can open it too.
 */
export default function ExportMenu() {
  const open = useUiStore((s) => s.activeModal === "export");
  const setActiveModal = useUiStore((s) => s.setActiveModal);

  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => setActiveModal(next ? "export" : null)}
    >
      <Menu.Trigger
        aria-label="Export"
        title="Export GPX or KML"
        className={`map-surface flex items-center justify-center h-9 w-9 max-sm:h-[50px] max-sm:w-[50px] cursor-pointer transition-colors ${
          open ? "text-ink" : "text-charcoal hover:text-ink"
        }`}
      >
        <Download size={17} strokeWidth={1.75} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={6} className="z-30">
          <Menu.Popup className="map-surface w-[276px] p-1 outline-none transition-opacity duration-100 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0">
            <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-slate-warm">
              Markers, range rings and direction of travel
            </div>
            <Menu.Item onClick={downloadGPX} className={itemClass}>
              <span className="text-[13px] font-medium text-ink">Download GPX</span>
              <span className="text-[12px] text-warm-gray">For handheld GPS units</span>
            </Menu.Item>
            <Menu.Item onClick={downloadKML} className={itemClass}>
              <span className="text-[13px] font-medium text-ink">Download KML</span>
              <span className="text-[12px] text-warm-gray">For Google Earth and mapping tools</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
