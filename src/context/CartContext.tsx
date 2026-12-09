import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  addDaysToYmd,
  buildSequentialDates,
  getDefaultEventDateStr,
  getTodayLocalDateStr,
  isValidYmdDate,
  sortUniqueDates,
} from '../lib/rentalScheduling';
import { formatShortDate } from '../lib/formatters';

interface PersistedCartState {
  eventDates?: string[];
  startDate?: string;
  endDate?: string;
  eventLocation: string;
  cartToyIds: string[];
  cartQuantities?: Record<string, number>;
}

const STORAGE_KEY = 'locabrink_public_cart_v2';

function sanitizeInitialDates(rawDates?: string[]): string[] {
  const today = getTodayLocalDateStr();
  const validFuture = sortUniqueDates(rawDates ?? []).filter((d) => d >= today);
  if (validFuture.length === 0) return [getDefaultEventDateStr()];

  const sequential: string[] = [validFuture[0]];
  for (let i = 1; i < validFuture.length; i += 1) {
    const expectedNext = addDaysToYmd(sequential[sequential.length - 1], 1);
    if (validFuture[i] === expectedNext) {
      sequential.push(validFuture[i]);
    } else {
      break;
    }
  }
  return sequential;
}

function sanitizeQuantities(
  raw: unknown,
  validIds: string[],
): Record<string, number> {
  const allowed = new Set(validIds);
  const next: Record<string, number> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [id, qtyRaw] of Object.entries(raw as Record<string, unknown>)) {
      if (!allowed.has(id)) continue;
      const qty = Math.round(Number(qtyRaw ?? 1));
      if (Number.isFinite(qty) && qty >= 1) {
        next[id] = qty;
      }
    }
  }
  for (const id of validIds) {
    if (!next[id]) next[id] = 1;
  }
  return next;
}

function readInitialCartState(): {
  eventDates: string[];
  eventLocation: string;
  cartToyIds: string[];
  cartQuantities: Record<string, number>;
} {
  const fallback = {
    eventDates: [getDefaultEventDateStr()],
    eventLocation: '',
    cartToyIds: [],
    cartQuantities: {},
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw =
      window.sessionStorage.getItem(STORAGE_KEY) ??
      window.sessionStorage.getItem('locabrink_public_cart_v1');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedCartState>;

    let candidateDates: string[] = [];
    if (Array.isArray(parsed.eventDates) && parsed.eventDates.length > 0) {
      candidateDates = parsed.eventDates.filter(
        (d): d is string => typeof d === 'string',
      );
    } else if (typeof parsed.startDate === 'string' && parsed.startDate) {
      candidateDates = [parsed.startDate];
    }

    const cartToyIds = Array.isArray(parsed.cartToyIds)
      ? parsed.cartToyIds.filter((id): id is string => typeof id === 'string')
      : [];

    return {
      eventDates: sanitizeInitialDates(candidateDates),
      eventLocation:
        typeof parsed.eventLocation === 'string' ? parsed.eventLocation : '',
      cartToyIds,
      cartQuantities: sanitizeQuantities(parsed.cartQuantities, cartToyIds),
    };
  } catch {
    return fallback;
  }
}

export interface DateMutationResult {
  ok: boolean;
  error?: string;
}

interface CartContextValue {
  eventDates: string[];
  startDate: string;
  endDate: string;
  eventLocation: string;
  cartToyIds: string[];
  cartQuantities: Record<string, number>;
  isDrawerOpen: boolean;
  isCheckoutOpen: boolean;
  removedUnavailableNames: string[];
  dateFeedbackError: string | null;
  clearDateFeedbackError: () => void;
  setPrimaryEventDate: (nextDate: string) => DateMutationResult;
  addExtraEventDate: (preferredDate?: string) => DateMutationResult;
  updateEventDateAt: (index: number, nextDate: string) => DateMutationResult;
  removeEventDateAt: (index: number) => void;
  setEventDates: (dates: string[]) => void;
  setEventLocation: (location: string) => void;
  getToyQuantity: (toyId: string) => number;
  setToyQuantity: (toyId: string, qty: number, maxQty?: number) => void;
  addToCart: (toyId: string, qty?: number) => void;
  removeFromCart: (toyId: string) => void;
  toggleCartItem: (toyId: string, qty?: number) => void;
  clearCart: () => void;
  reserveNow: (toyId: string, qty?: number) => void;
  clampCartQuantities: (maxByToyId: Map<string, number>) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  proceedToCheckout: () => void;
  closeCheckout: () => void;
  pruneUnavailableFromCart: (
    unavailableToyIds: Set<string>,
    toyNamesById: Map<string, string>,
  ) => void;
  dismissRemovedAlert: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(readInitialCartState);
  const [eventDates, setEventDatesState] = useState<string[]>(
    initial.eventDates,
  );
  const [eventLocation, setEventLocation] = useState(initial.eventLocation);
  const [cartToyIds, setCartToyIds] = useState<string[]>(initial.cartToyIds);
  const [cartQuantities, setCartQuantities] = useState<Record<string, number>>(
    initial.cartQuantities,
  );

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [removedUnavailableNames, setRemovedUnavailableNames] = useState<
    string[]
  >([]);
  const [dateFeedbackError, setDateFeedbackError] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedCartState = {
        eventDates,
        startDate: eventDates[0],
        endDate: eventDates[eventDates.length - 1],
        eventLocation,
        cartToyIds,
        cartQuantities,
      };
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [eventDates, eventLocation, cartToyIds, cartQuantities]);

  const clearDateFeedbackError = useCallback(() => {
    setDateFeedbackError(null);
  }, []);

  const updateEventDateAt = useCallback(
    (index: number, nextDateRaw: string): DateMutationResult => {
      const nextDate = nextDateRaw.trim();
      if (!isValidYmdDate(nextDate)) {
        const msg = 'Informe uma data válida.';
        setDateFeedbackError(msg);
        return { ok: false, error: msg };
      }
      const today = getTodayLocalDateStr();
      if (nextDate < today) {
        const msg = 'Não é possível selecionar uma data no passado.';
        setDateFeedbackError(msg);
        return { ok: false, error: msg };
      }

      if (index <= 0) {
        setEventDatesState((prev) =>
          buildSequentialDates(nextDate, Math.max(1, prev.length)),
        );
        setDateFeedbackError(null);
        return { ok: true };
      }

      const firstDate = eventDates[0] ?? getDefaultEventDateStr();
      const expectedDate = addDaysToYmd(firstDate, index);

      if (nextDate !== expectedDate) {
        const msg = `As datas precisam ser sequenciais (dias consecutivos). A ${index + 1}ª data deve ser ${formatShortDate(expectedDate)}.`;
        setDateFeedbackError(msg);
        return { ok: false, error: msg };
      }

      setDateFeedbackError(null);
      return { ok: true };
    },
    [eventDates],
  );

  const setPrimaryEventDate = useCallback(
    (nextDate: string): DateMutationResult => {
      return updateEventDateAt(0, nextDate);
    },
    [updateEventDateAt],
  );

  const addExtraEventDate = useCallback(
    (preferredDate?: string): DateMutationResult => {
      const today = getTodayLocalDateStr();
      const firstDate = eventDates[0] ?? getDefaultEventDateStr();
      const expectedNext = addDaysToYmd(firstDate, eventDates.length);

      if (preferredDate) {
        const trimmed = preferredDate.trim();
        if (!isValidYmdDate(trimmed) || trimmed < today) {
          const msg = 'Selecione uma data futura válida.';
          setDateFeedbackError(msg);
          return { ok: false, error: msg };
        }
        if (trimmed !== expectedNext) {
          const msg = `As datas precisam ser sequenciais (dias consecutivos). A próxima data deve ser ${formatShortDate(expectedNext)}.`;
          setDateFeedbackError(msg);
          return { ok: false, error: msg };
        }
      }

      setEventDatesState((prev) =>
        buildSequentialDates(prev[0] ?? firstDate, prev.length + 1),
      );
      setDateFeedbackError(null);
      return { ok: true };
    },
    [eventDates],
  );

  const removeEventDateAt = useCallback((index: number) => {
    if (index <= 0) return;
    setEventDatesState((prev) => {
      if (prev.length <= 1 || index >= prev.length) return prev;
      return prev.slice(0, index);
    });
    setDateFeedbackError(null);
  }, []);

  const setEventDates = useCallback((dates: string[]) => {
    setEventDatesState(sanitizeInitialDates(dates));
    setDateFeedbackError(null);
  }, []);

  const getToyQuantity = useCallback(
    (toyId: string) => Math.max(1, Math.round(cartQuantities[toyId] ?? 1)),
    [cartQuantities],
  );

  const setToyQuantity = useCallback(
    (toyId: string, qty: number, maxQty?: number) => {
      const rounded = Math.max(1, Math.round(Number(qty) || 1));
      const clamped =
        maxQty !== undefined && Number.isFinite(maxQty) && maxQty >= 1
          ? Math.min(rounded, Math.round(maxQty))
          : rounded;
      setCartQuantities((prev) => ({
        ...prev,
        [toyId]: clamped,
      }));
    },
    [],
  );

  const addToCart = useCallback((toyId: string, qty = 1) => {
    const safeQty = Math.max(1, Math.round(Number(qty) || 1));
    setCartToyIds((prev) => (prev.includes(toyId) ? prev : [...prev, toyId]));
    setCartQuantities((prev) => ({
      ...prev,
      [toyId]: safeQty,
    }));
    setRemovedUnavailableNames([]);
  }, []);

  const removeFromCart = useCallback((toyId: string) => {
    setCartToyIds((prev) => prev.filter((id) => id !== toyId));
    setCartQuantities((prev) => {
      if (!(toyId in prev)) return prev;
      const next = { ...prev };
      delete next[toyId];
      return next;
    });
  }, []);

  const toggleCartItem = useCallback((toyId: string, qty = 1) => {
    const safeQty = Math.max(1, Math.round(Number(qty) || 1));
    setCartToyIds((prev) => {
      const exists = prev.includes(toyId);
      if (exists) {
        setCartQuantities((qPrev) => {
          if (!(toyId in qPrev)) return qPrev;
          const next = { ...qPrev };
          delete next[toyId];
          return next;
        });
        return prev.filter((id) => id !== toyId);
      }
      setCartQuantities((qPrev) => ({
        ...qPrev,
        [toyId]: safeQty,
      }));
      return [...prev, toyId];
    });
    setRemovedUnavailableNames([]);
  }, []);

  const clearCart = useCallback(() => {
    setCartToyIds([]);
    setCartQuantities({});
  }, []);

  const reserveNow = useCallback((toyId: string, qty = 1) => {
    const safeQty = Math.max(1, Math.round(Number(qty) || 1));
    setCartToyIds((prev) => (prev.includes(toyId) ? prev : [...prev, toyId]));
    setCartQuantities((prev) => ({
      ...prev,
      [toyId]: safeQty,
    }));
    setRemovedUnavailableNames([]);
    setIsDrawerOpen(true);
  }, []);

  const clampCartQuantities = useCallback((maxByToyId: Map<string, number>) => {
    setCartQuantities((prev) => {
      let changed = false;
      const next: Record<string, number> = { ...prev };
      for (const [toyId, maxAvail] of maxByToyId.entries()) {
        if (maxAvail <= 0) continue;
        const current = next[toyId] ?? 1;
        if (current > maxAvail) {
          next[toyId] = maxAvail;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const openDrawer = useCallback(() => {
    setIsDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setIsDrawerOpen(false);
  }, []);

  const proceedToCheckout = useCallback(() => {
    setIsDrawerOpen(false);
    setIsCheckoutOpen(true);
  }, []);

  const closeCheckout = useCallback(() => {
    setIsCheckoutOpen(false);
  }, []);

  const pruneUnavailableFromCart = useCallback(
    (unavailableToyIds: Set<string>, toyNamesById: Map<string, string>) => {
      setCartToyIds((prev) => {
        const blocked = prev.filter((id) => unavailableToyIds.has(id));
        if (blocked.length === 0) return prev;
        const names = blocked
          .map((id) => toyNamesById.get(id))
          .filter((name): name is string => Boolean(name));
        if (names.length > 0) {
          setRemovedUnavailableNames(names);
        }
        setCartQuantities((qPrev) => {
          const next = { ...qPrev };
          for (const id of blocked) {
            delete next[id];
          }
          return next;
        });
        return prev.filter((id) => !unavailableToyIds.has(id));
      });
    },
    [],
  );

  const dismissRemovedAlert = useCallback(() => {
    setRemovedUnavailableNames([]);
  }, []);

  const startDate = eventDates[0] ?? getDefaultEventDateStr();
  const endDate = eventDates[eventDates.length - 1] ?? startDate;

  const value = useMemo<CartContextValue>(
    () => ({
      eventDates,
      startDate,
      endDate,
      eventLocation,
      cartToyIds,
      cartQuantities,
      isDrawerOpen,
      isCheckoutOpen,
      removedUnavailableNames,
      dateFeedbackError,
      clearDateFeedbackError,
      setPrimaryEventDate,
      addExtraEventDate,
      updateEventDateAt,
      removeEventDateAt,
      setEventDates,
      setEventLocation,
      getToyQuantity,
      setToyQuantity,
      addToCart,
      removeFromCart,
      toggleCartItem,
      clearCart,
      reserveNow,
      clampCartQuantities,
      openDrawer,
      closeDrawer,
      proceedToCheckout,
      closeCheckout,
      pruneUnavailableFromCart,
      dismissRemovedAlert,
    }),
    [
      eventDates,
      startDate,
      endDate,
      eventLocation,
      cartToyIds,
      cartQuantities,
      isDrawerOpen,
      isCheckoutOpen,
      removedUnavailableNames,
      dateFeedbackError,
      clearDateFeedbackError,
      setPrimaryEventDate,
      addExtraEventDate,
      updateEventDateAt,
      removeEventDateAt,
      setEventDates,
      getToyQuantity,
      setToyQuantity,
      addToCart,
      removeFromCart,
      toggleCartItem,
      clearCart,
      reserveNow,
      clampCartQuantities,
      openDrawer,
      closeDrawer,
      proceedToCheckout,
      closeCheckout,
      pruneUnavailableFromCart,
      dismissRemovedAlert,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart deve ser utilizado dentro de um CartProvider.');
  }
  return ctx;
}
