import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface PersistedCartState {
  startDate: string;
  endDate: string;
  eventLocation: string;
  cartToyIds: string[];
}

const STORAGE_KEY = 'locabrink_public_cart_v1';

const DEFAULT_CART_STATE: PersistedCartState = {
  startDate: '2026-12-19',
  endDate: '2026-12-19',
  eventLocation: '',
  cartToyIds: [],
};

function readInitialCartState(): PersistedCartState {
  if (typeof window === 'undefined') return DEFAULT_CART_STATE;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CART_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedCartState>;
    return {
      startDate:
        typeof parsed.startDate === 'string' && parsed.startDate
          ? parsed.startDate
          : DEFAULT_CART_STATE.startDate,
      endDate:
        typeof parsed.endDate === 'string' && parsed.endDate
          ? parsed.endDate
          : DEFAULT_CART_STATE.endDate,
      eventLocation:
        typeof parsed.eventLocation === 'string' ? parsed.eventLocation : '',
      cartToyIds: Array.isArray(parsed.cartToyIds)
        ? parsed.cartToyIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return DEFAULT_CART_STATE;
  }
}

interface CartContextValue {
  startDate: string;
  endDate: string;
  eventLocation: string;
  cartToyIds: string[];
  isDrawerOpen: boolean;
  isCheckoutOpen: boolean;
  removedUnavailableNames: string[];
  setEventDates: (start: string, end: string) => void;
  setEventLocation: (location: string) => void;
  addToCart: (toyId: string) => void;
  removeFromCart: (toyId: string) => void;
  toggleCartItem: (toyId: string) => void;
  clearCart: () => void;
  reserveNow: (toyId: string) => void;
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
  const [initial] = useState<PersistedCartState>(readInitialCartState);
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [eventLocation, setEventLocation] = useState(initial.eventLocation);
  const [cartToyIds, setCartToyIds] = useState<string[]>(initial.cartToyIds);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [removedUnavailableNames, setRemovedUnavailableNames] = useState<
    string[]
  >([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedCartState = {
        startDate,
        endDate,
        eventLocation,
        cartToyIds,
      };
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [startDate, endDate, eventLocation, cartToyIds]);

  const setEventDates = useCallback((nextStart: string, nextEnd: string) => {
    setStartDate(nextStart);
    setEndDate(nextEnd < nextStart ? nextStart : nextEnd);
  }, []);

  const addToCart = useCallback((toyId: string) => {
    setCartToyIds((prev) => (prev.includes(toyId) ? prev : [...prev, toyId]));
    setRemovedUnavailableNames([]);
  }, []);

  const removeFromCart = useCallback((toyId: string) => {
    setCartToyIds((prev) => prev.filter((id) => id !== toyId));
  }, []);

  const toggleCartItem = useCallback((toyId: string) => {
    setCartToyIds((prev) =>
      prev.includes(toyId)
        ? prev.filter((id) => id !== toyId)
        : [...prev, toyId],
    );
    setRemovedUnavailableNames([]);
  }, []);

  const clearCart = useCallback(() => {
    setCartToyIds([]);
  }, []);

  const reserveNow = useCallback((toyId: string) => {
    setCartToyIds((prev) => (prev.includes(toyId) ? prev : [...prev, toyId]));
    setRemovedUnavailableNames([]);
    setIsDrawerOpen(true);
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
        return prev.filter((id) => !unavailableToyIds.has(id));
      });
    },
    [],
  );

  const dismissRemovedAlert = useCallback(() => {
    setRemovedUnavailableNames([]);
  }, []);

  const value = useMemo<CartContextValue>(
    () => ({
      startDate,
      endDate,
      eventLocation,
      cartToyIds,
      isDrawerOpen,
      isCheckoutOpen,
      removedUnavailableNames,
      setEventDates,
      setEventLocation,
      addToCart,
      removeFromCart,
      toggleCartItem,
      clearCart,
      reserveNow,
      openDrawer,
      closeDrawer,
      proceedToCheckout,
      closeCheckout,
      pruneUnavailableFromCart,
      dismissRemovedAlert,
    }),
    [
      startDate,
      endDate,
      eventLocation,
      cartToyIds,
      isDrawerOpen,
      isCheckoutOpen,
      removedUnavailableNames,
      setEventDates,
      addToCart,
      removeFromCart,
      toggleCartItem,
      clearCart,
      reserveNow,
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
