import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ClearButton, { useClearFeedback } from './ClearButton.jsx';
import { useEnhanced } from './Enhanced.jsx';
// Styles live in searchbar.css, imported last from main.jsx so they override the old per-page search styles.

/*
 * SearchBar — the one search bar used by every page.
 *
 *   <SearchBar
 *     value={search}
 *     onChange={setSearch}                // receives the plain string
 *     placeholder="Search by student ID, name or email"
 *     ariaLabel="Search students"
 *     onSubmit={() => load(search)}       // optional: Enter / magnifier click
 *     activeCount={2}                     // optional: number shown on the filter icon
 *     chips={[{key,label,onRemove}]}      // optional: selected filters shown as removable pills
 *     onClearFilters={() => reset()}      // optional: "Clear all" in the popup
 *   >
 *     ...filter fields (labels, selects, inputs)...   <- optional; adds the filter icon
 *   </SearchBar>
 *
 * Without children there is no filter icon. With children, the funnel icon opens a
 * "Refine results" popup under the bar that holds those fields.
 */

const SearchIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>;
const FilterIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.6 4.5h16.8a.9.9 0 0 1 .7 1.5L14.5 13.7v5.4a.9.9 0 0 1-1.3.8l-3-1.5a.9.9 0 0 1-.5-.8v-3.9L2.9 6A.9.9 0 0 1 3.6 4.5Z" /></svg>;
const CloseIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>;

export default function SearchBar({
  value = '',
  onChange,
  onSubmit,
  placeholder = 'Search',
  ariaLabel,
  disabled = false,
  children,
  activeCount = 0,
  chips = [],
  onClearFilters,
  filterTitle = 'Refine results',
  className = '',
  inputProps = {},
  filtersOnly = false,
}) {
  const hasFilters = children !== undefined && children !== null && children !== false;
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const toggleRef = useRef(null);
  const panelId = useId();
  const notifyCleared = useClearFeedback();
  const enhanced = useEnhanced();

  if (enhanced?.studentSelected) return null;

  // Close the popup on outside click / Escape. Clicks inside the app's enhanced <select>
  // list (".ss-list", appended to <body> by main.jsx) count as inside.
  /* useEffect(() => {
    if (!open) return undefined;
    const onPointer = event => {
      const target = event.target;
      if (rootRef.current?.contains(target)) return;
      if (target.closest?.('.ss-list, dialog, [role="dialog"]:not(.sb-popover)')) return;
      setOpen(false);
    };
    const onKey = event => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('.ss-list')) return; // let the open select list handle Escape first
      setOpen(false);
      toggleRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]); */

  const submit = () => { if (onSubmit) onSubmit(value); };

  const searchBar = <div className={`sb${enhanced?.searchBarTarget ? ' eh-top-searchbar' : ''} ${className}`.trim()} ref={rootRef} role="search">
    <div className="sb-row">{!filtersOnly && <div className={`sb-bar${disabled ? ' is-disabled' : ''}`}>
      <input
        ref={inputRef}
        className="sb-input"
        type="search"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        autoComplete="off"
        onChange={event => onChange && onChange(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && onSubmit) { event.preventDefault(); submit(); } }}
        {...inputProps}
      />
      {value !== '' && <button type="button" className="sb-clear-btn" aria-label="Clear search" disabled={disabled} onClick={() => { onChange && onChange(''); notifyCleared('Search cleared'); inputRef.current?.focus(); }}><CloseIcon /></button>}
      <button type="button" className="sb-search-icon" aria-label="Search" disabled={disabled} onClick={() => { submit(); inputRef.current?.focus(); }}><SearchIcon /></button>
    </div>}
      {hasFilters && <button
        ref={toggleRef}
        type="button"
        className={`sb-filter-btn is-icon-only${open ? ' is-open' : ''}${activeCount > 0 ? ' has-active' : ''}`}
        aria-label={activeCount > 0 ? `Filters, ${activeCount} active` : 'Filters'}
        aria-expanded={open}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => setOpen(current => !current)}
      >
        <FilterIcon />
        {activeCount > 0 && <span className="sb-badge" aria-hidden="true">{activeCount}</span>}
      </button>}
    </div>

    {hasFilters && open && <div className="sb-popover" id={panelId} role="group" aria-label={filterTitle}>
      {chips.length > 0 && <div className="sb-chips">{chips.map(chip => <button type="button" key={chip.key} className="sb-chip" onClick={() => { chip.onRemove(); notifyCleared('Filter cleared'); }} aria-label={`Remove filter ${chip.label}`}>{chip.label}<CloseIcon /></button>)}</div>}
      <div className="sb-filters">{children}</div>
      {onClearFilters && <div className="sb-popover-footer"><ClearButton className="secondary-button" disabled={activeCount === 0} onClear={onClearFilters}>Clear</ClearButton></div>}
    </div>}
  </div>;

  return enhanced?.searchBarTarget ? createPortal(searchBar, enhanced.searchBarTarget) : searchBar;
}
