import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  Globe2,
  Loader2,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import {
  loadCountries,
  loadDistrictsForRegion,
  type CountryOption,
} from '../../data/locations';

export interface SearchableSelectOption {
  value: string;
  label: string;
  badge?: string;
  keywords?: string;
}

interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  loading?: boolean;
  required?: boolean;
  allowCustom?: boolean;
  allowClear?: boolean;
  icon?: React.ReactNode;
  pinnedValues?: string[];
  className?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select an option...',
  searchPlaceholder = 'Search...',
  emptyText = 'No matching options found.',
  disabled = false,
  loading = false,
  required = false,
  allowCustom = false,
  allowClear = false,
  icon,
  pinnedValues = [],
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [openUpward, setOpenUpward] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value.toLowerCase() === value.trim().toLowerCase()) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      if (pinnedValues.length === 0) return options;
      const pinSet = new Set(pinnedValues.map((v) => v.toLowerCase()));
      const pinned = options.filter((o) => pinSet.has(o.value.toLowerCase()));
      const rest = options.filter((o) => !pinSet.has(o.value.toLowerCase()));
      return [...pinned, ...rest];
    }
    return options.filter((o) => {
      const hay = `${o.label} ${o.value} ${o.badge || ''} ${o.keywords || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query, pinnedValues]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(
    () =>
      Boolean(trimmedQuery) &&
      options.some(
        (o) =>
          o.value.toLowerCase() === trimmedQuery.toLowerCase() ||
          o.label.toLowerCase() === trimmedQuery.toLowerCase()
      ),
    [options, trimmedQuery]
  );

  const showCustomOption = allowCustom && trimmedQuery.length > 0 && !hasExactMatch;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        setOpenUpward(spaceBelow < 290 && rect.top > 290);
      }
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-opt-index="${activeIndex}"]`) as HTMLElement | null;
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery('');
  };

  const totalCount = filteredOptions.length + (showCustomOption ? 1 : 0);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!disabled && !loading) setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (totalCount === 0 ? 0 : (prev + 1) % totalCount));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (totalCount === 0 ? 0 : (prev - 1 + totalCount) % totalCount));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex < filteredOptions.length) {
        handleSelect(filteredOptions[activeIndex].value);
      } else if (showCustomOption) {
        handleSelect(trimmedQuery);
      }
    }
  };

  const displayLabel = selectedOption ? selectedOption.label : value;

  return (
    <div ref={containerRef} className={`relative w-full ${className}`} onKeyDown={handleKeyDown}>
      {/* Hidden input keeps native HTML5 required validation active */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0 w-full opacity-0"
        />
      )}

      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs transition-all cursor-pointer ${
          open
            ? 'border-emerald-600 ring-2 ring-emerald-500/20 dark:border-emerald-500'
            : 'border-slate-300 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-600'
        } ${
          disabled
            ? 'bg-slate-100 text-slate-400 cursor-not-allowed hover:border-slate-300 dark:bg-slate-900/60 dark:text-slate-500'
            : 'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100'
        }`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {icon && (
            <span className={`shrink-0 ${disabled ? 'text-slate-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
              {icon}
            </span>
          )}
          {selectedOption?.badge && (
            <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
              {selectedOption.badge}
            </span>
          )}
          <span
            className={`truncate ${
              displayLabel ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {loading && !displayLabel ? 'Loading options...' : displayLabel || placeholder}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1">
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />}
          {allowClear && value && !disabled && !loading && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${open ? 'rotate-180 text-emerald-600' : ''}`}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute left-0 right-0 z-[120] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
            openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {/* Sticky search input */}
          <div className="border-b border-slate-100 bg-slate-50/90 p-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-slate-400">
              <span>
                {loading
                  ? 'Loading list...'
                  : `${filteredOptions.length} option${filteredOptions.length === 1 ? '' : 's'}`}
              </span>
              {pinnedValues.length > 0 && !query && (
                <span className="font-medium text-emerald-700 dark:text-emerald-400">Suggested first</span>
              )}
            </div>
          </div>

          <div ref={listRef} className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
            {filteredOptions.map((opt, idx) => {
              const isSelected = opt.value.toLowerCase() === value.trim().toLowerCase();
              const isActive = idx === activeIndex;
              return (
                <button
                  key={`${opt.value}-${opt.badge || idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-opt-index={idx}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(opt.value)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-50 font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                      : isActive
                        ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    {opt.badge && (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          isSelected
                            ? 'bg-emerald-200/70 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {opt.badge}
                      </span>
                    )}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                </button>
              );
            })}

            {showCustomOption && (
              <button
                type="button"
                data-opt-index={filteredOptions.length}
                onMouseEnter={() => setActiveIndex(filteredOptions.length)}
                onClick={() => handleSelect(trimmedQuery)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border border-dashed border-emerald-300 px-2.5 py-2 text-left text-xs font-medium text-emerald-800 transition-colors cursor-pointer dark:border-emerald-800 dark:text-emerald-300 ${
                  activeIndex === filteredOptions.length
                    ? 'bg-emerald-50 dark:bg-emerald-950/50'
                    : 'hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30'
                }`}
              >
                <span className="truncate">Use &ldquo;{trimmedQuery}&rdquo;</span>
                <span className="shrink-0 text-[10px] opacity-75">Custom</span>
              </button>
            )}

            {filteredOptions.length === 0 && !showCustomOption && (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                {loading ? 'Loading options...' : emptyText}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface LocationCascadeFieldsProps {
  country: string;
  region: string;
  district: string;
  onChange: (next: { country: string; region: string; district: string }) => void;
  required?: boolean;
  labelClassName?: string;
}

/**
 * Cascading searchable dropdown group:
 *   Country (all 249 countries)
 *     -> Region / State (all regions of selected country)
 *     -> District / Municipality (all 261 official MMDAs for Ghana, live lookup + custom entry for other countries)
 */
export const LocationCascadeFields: React.FC<LocationCascadeFieldsProps> = ({
  country,
  region,
  district,
  onChange,
  required = false,
  labelClassName = 'block text-xs font-medium mb-1.5',
}) => {
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [districtItems, setDistrictItems] = useState<string[]>([]);
  const [districtsLoading, setDistrictsLoading] = useState(false);
  const [districtSource, setDistrictSource] = useState<'local' | 'live' | 'none'>('none');

  useEffect(() => {
    let mounted = true;
    setCountriesLoading(true);
    loadCountries()
      .then((list) => {
        if (mounted) setCountries(list);
      })
      .finally(() => {
        if (mounted) setCountriesLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const selectedCountry = useMemo(
    () =>
      countries.find((c) => c.name.toLowerCase() === country.trim().toLowerCase()) ||
      null,
    [countries, country]
  );

  const countryOptions = useMemo<SearchableSelectOption[]>(
    () =>
      countries.map((c) => ({
        value: c.name,
        label: c.name,
        badge: c.code,
        keywords: c.code,
      })),
    [countries]
  );

  const regionOptions = useMemo<SearchableSelectOption[]>(
    () =>
      (selectedCountry?.regions || []).map((r) => ({
        value: r.name,
        label: r.name,
        keywords: r.code,
      })),
    [selectedCountry]
  );

  useEffect(() => {
    let cancelled = false;
    if (!country.trim() || !region.trim()) {
      setDistrictItems([]);
      setDistrictSource('none');
      setDistrictsLoading(false);
      return;
    }
    setDistrictsLoading(true);
    loadDistrictsForRegion(country, region)
      .then((res) => {
        if (cancelled) return;
        setDistrictItems(res.items);
        setDistrictSource(res.source);
      })
      .finally(() => {
        if (!cancelled) setDistrictsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [country, region]);

  const districtOptions = useMemo<SearchableSelectOption[]>(
    () => districtItems.map((name) => ({ value: name, label: name })),
    [districtItems]
  );

  const isGhana = country.trim().toLowerCase() === 'ghana';

  return (
    <>
      <div>
        <label className={labelClassName}>Country {required ? '*' : ''}</label>
        <SearchableSelect
          value={country}
          onChange={(nextCountry) => {
            if (nextCountry.trim().toLowerCase() !== country.trim().toLowerCase()) {
              onChange({ country: nextCountry, region: '', district: '' });
            }
          }}
          options={countryOptions}
          pinnedValues={['Ghana', 'Nigeria', 'Kenya', 'South Africa', 'United Kingdom', 'United States']}
          placeholder="Select country..."
          searchPlaceholder="Search all countries or code (e.g. GH)..."
          loading={countriesLoading}
          required={required}
          icon={<Globe2 className="h-3.5 w-3.5" />}
        />
      </div>

      <div>
        <label className={labelClassName}>
          {isGhana ? 'Region' : 'Region / State'} {required ? '*' : ''}
        </label>
        <SearchableSelect
          value={region}
          onChange={(nextRegion) => {
            if (nextRegion.trim().toLowerCase() !== region.trim().toLowerCase()) {
              onChange({ country, region: nextRegion, district: '' });
            }
          }}
          options={regionOptions}
          disabled={!country.trim()}
          loading={countriesLoading && Boolean(country.trim())}
          allowCustom
          required={required}
          placeholder={!country.trim() ? 'Select a country first' : isGhana ? 'Select region...' : 'Select region / state...'}
          searchPlaceholder={isGhana ? 'Search 16 Ghana regions...' : `Search regions in ${country}...`}
          emptyText="No predefined regions found — type to enter yours."
          icon={<MapPin className="h-3.5 w-3.5" />}
        />
      </div>

      <div>
        <label className={labelClassName}>
          {isGhana ? 'District / Municipality' : 'District / County / City'} {required ? '*' : ''}
        </label>
        <SearchableSelect
          value={district}
          onChange={(nextDistrict) => onChange({ country, region, district: nextDistrict })}
          options={districtOptions}
          disabled={!region.trim()}
          loading={districtsLoading}
          allowCustom
          required={required}
          placeholder={
            !region.trim()
              ? 'Select a region first'
              : districtsLoading
                ? 'Loading districts...'
                : isGhana
                  ? 'Select district / MMDA...'
                  : 'Select district / city...'
          }
          searchPlaceholder={
            isGhana ? `Search districts in ${region}...` : `Search or type district in ${region}...`
          }
          emptyText={
            districtSource === 'none'
              ? 'Type your district name above and select "Use ...".'
              : 'No matching districts found.'
          }
          icon={<Building2 className="h-3.5 w-3.5" />}
        />
      </div>
    </>
  );
};
