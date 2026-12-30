import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/** The search box of a list. The search of the top bar opens lists with ?q=, also while the list is already open. */
export function useLinkedSearch() {
  const { search: query, key } = useLocation();
  const linked = new URLSearchParams(query).get('q') ?? '';
  const [search, setSearch] = useState(linked);
  useEffect(() => setSearch(linked), [linked, key]);
  return [search, setSearch] as const;
}
