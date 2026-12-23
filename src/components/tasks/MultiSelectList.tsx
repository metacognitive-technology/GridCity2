import { useState } from 'react';
import { textMatchesKeyword } from './types';

type Option = { id: string; label: string };

/**
 * Fixed-height list box. Each row toggles, so several items can be selected,
 * and the list scrolls inside the dialog instead of growing with it.
 * A keyword hides rows that do not match; hidden rows stay selected.
 */
export function MultiSelectList({
  legend,
  empty,
  options,
  selected,
  onChange,
  optionTestId,
  listTestId,
  filterTestId,
}: {
  legend: string;
  empty: string;
  options: Option[];
  selected: string[];
  onChange: (ids: string[]) => void;
  optionTestId: string;
  listTestId: string;
  filterTestId?: string;
}) {
  const [keyword, setKeyword] = useState('');
  const chosen = new Set(selected);
  const visible = filterTestId
    ? options.filter((option) => textMatchesKeyword(option.label, keyword))
    : options;
  return (
    <fieldset className="mb-3">
      <legend className="text-xs font-bold text-slate-500 mb-1">{legend}</legend>
      {filterTestId && (
        <input
          type="search"
          data-testid={filterTestId}
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="Keyword"
          aria-label={`Filter ${legend} by keyword`}
          className="w-full mb-1 px-2 py-1 rounded-lg border border-slate-200 text-xs bg-white"
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
        />
      )}
      <div
        role="listbox"
        aria-multiselectable="true"
        aria-label={legend}
        data-testid={listTestId}
        className="h-44 overflow-y-scroll rounded-xl border border-slate-200 bg-white"
      >
        {options.length === 0 && <p className="px-2 py-2 text-xs text-slate-400">{empty}</p>}
        {options.length > 0 && visible.length === 0 && (
          <p className="px-2 py-2 text-xs text-slate-400">No matches.</p>
        )}
        {visible.map((option) => {
          const on = chosen.has(option.id);
          return (
            <label
              key={option.id}
              role="option"
              aria-selected={on}
              className={`flex items-center gap-2 px-2 py-1.5 text-xs cursor-pointer border-b border-slate-50 ${
                on ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50'
              }`}
            >
              <input
                type="checkbox"
                data-testid={optionTestId}
                checked={on}
                onChange={(event) => {
                  onChange(event.target.checked
                    ? (selected.includes(option.id) ? selected : [...selected, option.id])
                    : selected.filter((id) => id !== option.id));
                }}
              />
              <span className="truncate">{option.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
