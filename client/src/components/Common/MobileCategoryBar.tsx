import React, { useMemo, useRef, useState } from 'react';
import { ListFilter, Lock, Search, X } from 'lucide-react';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { ListScrollControls } from './ListScrollControls';

export interface MobileCategoryOption {
  id: string;
  label: string;
  count?: number;
  locked?: boolean;
}

interface MobileCategoryBarProps {
  options: MobileCategoryOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  allCategoriesLabel: string;
  searchPlaceholder: string;
  accentHex?: string;
}

export const MobileCategoryBar: React.FC<MobileCategoryBarProps> = ({
  options,
  selectedId,
  onSelect,
  allCategoriesLabel,
  searchPlaceholder,
  accentHex = '#06B6D4',
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const drawerScrollRef = useRef<HTMLDivElement | null>(null);

  const quickPills = useMemo(() => options.slice(0, 10), [options]);
  const filteredOptions = useMemo(
    () => options.filter((opt) => fuzzyMatch(query, opt.label)),
    [options, query],
  );

  return (
    <div className="lg:hidden space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="btn-mobile-categories"
          onClick={() => {
            setQuery('');
            setDrawerOpen(true);
          }}
          className="shrink-0 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#162033] border border-[#2A3B5C] text-sm font-bold text-white"
        >
          <ListFilter className="w-4 h-4 text-[#22D3EE]" />
          <span>{allCategoriesLabel}</span>
        </button>

        <div className="flex-1 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {quickPills.map((opt) => {
            const active = selectedId === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelect(opt.id)}
                style={
                  active
                    ? {
                        backgroundColor: accentHex,
                        borderColor: accentHex,
                        color: accentHex === '#06B6D4' ? '#030712' : '#FFFFFF',
                      }
                    : undefined
                }
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-sm font-bold ${
                  active ? '' : 'bg-[#111827] border-[#2A3B5C] text-white'
                }`}
              >
                {opt.locked && <Lock className="w-3.5 h-3.5 text-[#FBBF24]" />}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Full-Height Slide-Over Categories Drawer */}
      {drawerOpen && (
        <div
          data-focus-scope="modal"
          data-testid="mobile-categories-drawer"
          className="fixed inset-0 z-[85] bg-black/80 flex justify-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-w-sm h-full bg-[#0F172A] border-s border-[#2A3B5C] p-4 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-1">
              <h2 className="text-lg font-extrabold text-white">{allCategoriesLabel}</h2>
              <button
                type="button"
                data-testid="btn-close-mobile-categories"
                onClick={() => setDrawerOpen(false)}
                className="p-2.5 rounded-xl bg-[#162033] border border-[#2A3B5C] text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] ps-10 pe-3 py-3 text-base text-white placeholder:text-[#94A3B8]"
              />
            </div>

            <div className="relative flex-1 min-h-0 flex flex-col">
              <div ref={drawerScrollRef} className="flex-1 overflow-y-auto space-y-2 pe-1">
              {filteredOptions.map((opt) => {
                const active = selectedId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onSelect(opt.id);
                      setDrawerOpen(false);
                    }}
                    style={
                      active
                        ? {
                            backgroundColor: accentHex,
                            borderColor: accentHex,
                            color: accentHex === '#06B6D4' ? '#030712' : '#FFFFFF',
                          }
                        : undefined
                    }
                    className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-base font-bold ${
                      active ? '' : 'bg-[#162033] border-[#2A3B5C] text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      {opt.locked && <Lock className="w-4 h-4 text-[#FBBF24] shrink-0" />}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {typeof opt.count === 'number' && (
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-xs font-bold shrink-0 ms-2 ${
                          active ? 'bg-[#030712]/25 text-white' : 'bg-[#0B1221] text-[#CBD5E1]'
                        }`}
                      >
                        {opt.count}
                      </span>
                    )}
                  </button>
                );
              })}
              </div>
              <ListScrollControls
                scrollRef={drawerScrollRef}
                contentKey={`${drawerOpen}-${filteredOptions.length}`}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
