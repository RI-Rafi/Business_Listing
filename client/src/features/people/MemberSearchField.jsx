import { useEffect, useRef, useState } from 'react';
import { RatingSummary } from '../services/components/ServiceRating.jsx';

export function businessLocation(shop) {
  return [shop.category, shop.area, shop.city].filter(Boolean).join(' · ');
}

export default function MemberSearchField({ business, term, matches, onChange, onSelect, disabled, open, setOpen }) {
  const field = useRef(null);
  const [active, setActive] = useState(-1);
  const list = useRef(null);
  const expanded = open && matches.length > 0;

  // Wait until the click lands before removing the inline list. Otherwise
  // the date controls below it can move between pointer-down and click.
  useEffect(() => {
    if (!open) return;
    function outside(event) {
      if (!field.current?.contains(event.target)) {
        setOpen(false);
        setActive(-1);
      }
    }
    document.addEventListener('click', outside, true);
    return () => document.removeEventListener('click', outside, true);
  }, [open, setOpen]);

  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function select(item) {
    close();
    onSelect(item);
  }

  // The active index tracks keyboard focus. Enter chooses a suggestion and Escape dismisses the list.
  function handleKey(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Tab') close();
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    } else if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setOpen(true);
      if (event.key === 'ArrowDown') setActive((active + 1) % matches.length);
      else setActive(active <= 0 ? matches.length - 1 : active - 1);
    } else if (event.key === 'Enter') {
      if (expanded && matches[active]) {
        event.preventDefault();
        select(matches[active]);
      } else close();
    }
  }

  return <>
    <label htmlFor="people-query">{business ? 'Business name' : 'Search members by name, full email, ID or profile link'}</label>
    <div className="people-query" ref={field}>
      {/* PeoplePage.jsx handles the search delay and request. These input limits also apply to a manual form submission. */}
      <input id="people-query" type="search" role="combobox" autoComplete="off" aria-autocomplete="list"
        aria-expanded={expanded} aria-controls={expanded ? 'people-suggestions' : undefined}
        aria-activedescendant={expanded && active >= 0 ? 'people-option-' + active : undefined}
        required minLength={2} maxLength={254} value={term}
        placeholder={business ? 'Business name' : 'Name, email, ID or link'}
        onChange={event => {
          setActive(-1);
          onChange(event.target.value);
        }}
        onKeyDown={handleKey} onFocus={() => setOpen(true)} />
      <button className="button" disabled={disabled}>Search</button>
      {expanded && <ul id="people-suggestions" className="people-suggestions" ref={list} role="listbox"
        aria-label={business ? 'Matching businesses' : 'Matching people'}>
        {matches.map((item, i) => <li key={item.id} id={'people-option-' + i} role="option"
          aria-selected={active === i} onMouseDown={event => event.preventDefault()} onClick={() => select(item)}>
          <div>
            <strong>{item.name}</strong>
            <small>{business ? businessLocation(item) : item.id}</small>
          </div>
          {business ? <span className="suggestion-action" aria-hidden="true">Find people →</span>
            : <RatingSummary ratings={item.ratings} />}
        </li>)}
      </ul>}
    </div>
  </>;
}
