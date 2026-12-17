import { previewPath } from '../mobilePreview.js';
import mobileLogo from '../assets/mobile-logo.webp';
import { useState, useEffect, useSyncExternalStore, useRef } from 'react';
import { compareStickerStock, mobilePreview } from '../stickerCatalog.js';
import { watchCatalog } from '../watchCatalog.js';

const MIN_ORDER_AMOUNT = 300;
// Keep checkout paused unless a build explicitly reopens ordering.
const ORDERING_PAUSED = (import.meta.env.VITE_ORDERING_PAUSED ?? 'true') === 'true';
const ORDERING_PAUSED_LABEL = 'Ordering temporarily unavailable';
const CART_STORAGE_KEY = 'trendtopia-cart';
const WHATSAPP_NUMBER = '8801877087929'; // Replace with your actual WhatsApp business number

// Match the two-column grid below Tailwind's sm breakpoint.
const MOBILE_GRID = '(width < 640px)';

const isMobileGrid = () => window.matchMedia(MOBILE_GRID).matches;
function subscribeMobileGrid(listener) {
  const query = window.matchMedia(MOBILE_GRID);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

function GridImage({ image, mobileImage, name, lazy, priority }) {
  const [failures, setFailures] = useState(0);
  const [nearby, setNearby] = useState(() => !lazy || !window.IntersectionObserver);
  const frame = useRef(null);
  useEffect(() => {
    if (nearby || !lazy) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNearby(true);
        observer.disconnect();
      }
    }, { rootMargin: '240px 0px' });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [nearby, lazy]);

  const edge = previewPath(mobileImage);
  const preview = failures === 0 ? edge || mobileImage : failures === 1 && edge ? mobileImage : null;
  return (
    <picture ref={frame} className="block w-full h-full">
      {(!lazy || nearby) && <>
        {preview && <source media={MOBILE_GRID} type="image/webp" srcSet={preview} />}
        <img
          src={image}
          alt={name}
          className="w-full h-full object-cover"
          fetchPriority={priority ? 'high' : undefined}
          loading={lazy ? 'lazy' : undefined}
          onError={event => {
            if (preview && event.currentTarget.currentSrc !== event.currentTarget.src) {
              setFailures(previous => previous + 1);
            }
          }}
        />
      </>}
    </picture>
  );
}

export default function Storefront() {
  const mobileGrid = useSyncExternalStore(subscribeMobileGrid, isMobileGrid);
  const [catalog, setCatalog] = useState(() => mobileGrid ? mobilePreview() : null);
  const [categories, setCategories] = useState(() => catalog?.categories ?? ['সব']);
  const [live, setLive] = useState(false);
  const { products = [], sort, allModelGroupOrder = [], collectionGroupOrders = [] } = catalog ?? {};
  const [category, setSelectedCategory] = useState('সব');
  const selectedCategory = categories.includes(category) ? category : 'সব';
  const loading = !catalog;
  
  // Stock Warning Toast State
  const [catalogError, setCatalogError] = useState(false);
  const [stockToast, setStockToast] = useState(null);

  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      // Discard inventory and price fields from carts saved by earlier builds.
      return Array.isArray(parsed) ? parsed.filter(Boolean).map(({ id, qty }) => ({ id, qty })) : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutForm, setCheckoutForm] = useState({ name: '', phone: '', address: '' });
  const [checkoutError, setCheckoutError] = useState('');
  const [lightboxImage, setLightboxImage] = useState(null);

  useEffect(() => watchCatalog(mobileGrid, {
    onCategories: setCategories,
    onCatalog(next) {
      setCatalog(next);
      setLive(true);
      setCatalogError(false);
      const byId = new Map(next.products.map(product => [product.id, product]));
      setCart(previous => previous.flatMap(({ id, qty }) => {
        const product = byId.get(id);
        const allowed = Math.min(product?.stock ?? 0, Math.floor(qty));
        return product?.price > 0 && allowed > 0 ? [{ id, qty: allowed }] : [];
      }));
    },
    onUnavailable(failed) {
      setLive(false);
      setCatalogError(failed);
    },
  }), [mobileGrid]);

  useEffect(() => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  }, [cart]);

  // Share only IDs and requested quantities in this browser.
  const cartItems = cart.map(item => ({ ...products.find(p => p.id === item.id), ...item }));

  const triggerStockToast = (maxStock) => {
    setStockToast(`এই ডিজাইনটি ${maxStock}-টির বেশি নেয়া যাবে না, স্টক সীমিত`);
    setTimeout(() => {
      setStockToast(null);
    }, 3500);
  };

  const getStock = (product) => {
    const stock = Number(product?.stock);
    return Number.isFinite(stock) ? stock : 0;
  };

  const getCartQty = (productId) => cart.find(item => item.id === productId)?.qty ?? 0;

  const addToCart = (product) => {
    const stock = getStock(product);
    const currentQty = getCartQty(product.id);

    if (currentQty >= stock) {
      triggerStockToast(stock);
      return;
    }

    setCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        return prev.map(item => item.id === product.id ? { ...item, qty: item.qty + 1 } : item);
      }
      return [...prev, { id: product.id, qty: 1 }];
    });
  };

  const updateCartQty = (id, delta) => {
    const product = products.find(p => p.id === id);
    const stock = getStock(product);
    const currentQty = getCartQty(id);

    if (delta > 0 && currentQty >= stock) {
      triggerStockToast(stock);
      return;
    }

    setCart(prev => prev.map(item => {
      if (item.id !== id) return item;
      const newQty = Math.min(item.qty + delta, stock);
      return newQty > 0 ? { ...item, qty: newQty } : null;
    }).filter(Boolean));
  };

  const removeFromCart = (id) => setCart(prev => prev.filter(item => item.id !== id));

  const clearCart = () => {
    setCart([]);
    setCartOpen(false);
    setCheckoutOpen(false);
  };

  // Filter products by selected category
  const filteredProducts = products.filter(product => {
    return selectedCategory === 'সব' || 
      (Array.isArray(product.categories) && product.categories.includes(selectedCategory));
  });

  // Calculate dynamic design count per category
  const getCategoryCount = (catName) => {
    if (catName === 'সব') return products.length;
    return products.filter(p => Array.isArray(p.categories) && p.categories.includes(catName)).length;
  };

  // Two-Tier Sort: Products WITH STOCK come first, out-of-stock items at the bottom
  const modelGroupOrder = selectedCategory === 'সব'
    ? allModelGroupOrder
    : (collectionGroupOrders.find(collection => collection.name === selectedCategory)?.groups ?? []);
  const sortedAndFilteredProducts = !live && selectedCategory === 'সব'
    ? filteredProducts
    : [...filteredProducts].sort((a, b) => compareStickerStock(a, b, sort, modelGroupOrder));

  const totalCartPrice = cartItems.reduce((sum, item) => sum + (Number(item.price) || 0) * item.qty, 0);
  const totalCartItems = cart.reduce((sum, item) => sum + item.qty, 0);
  const amountNeeded = Math.max(0, MIN_ORDER_AMOUNT - totalCartPrice);
  const meetsMinimum = live && totalCartPrice >= MIN_ORDER_AMOUNT && cart.length > 0;
  const canCheckout = !ORDERING_PAUSED && meetsMinimum;
  const progressPercent = Math.min(100, Math.round((totalCartPrice / MIN_ORDER_AMOUNT) * 100));

  const openCart = () => {
    setCheckoutOpen(false);
    setCartOpen(true);
  };

  const tryCheckout = () => {
    if (ORDERING_PAUSED) return;
    if (!meetsMinimum) {
      setCartOpen(true);
      setCheckoutOpen(false);
      return;
    }
    setCheckoutError('');
    setCheckoutOpen(true);
    setCartOpen(true);
  };

  // Generate WhatsApp Order Link & Redirect User
  const handleWhatsAppCheckout = (e) => {
    e.preventDefault();
    if (ORDERING_PAUSED) return;
    if (!meetsMinimum) {
      setCheckoutError(`Minimum order is ৳${MIN_ORDER_AMOUNT}. Add ৳${amountNeeded} more.`);
      return;
    }
    if (!checkoutForm.name.trim() || !checkoutForm.phone.trim() || !checkoutForm.address.trim()) {
      setCheckoutError('Please fill in your name, phone, and delivery address.');
      return;
    }

    // Build formatted WhatsApp order message
    let message = `🛒 *New TrendTopia Order*\n\n`;
    message += `👤 *Customer Name:* ${checkoutForm.name}\n`;
    message += `📞 *Phone:* ${checkoutForm.phone}\n`;
    message += `🏠 *Address:* ${checkoutForm.address}\n\n`;
    message += `📦 *Ordered Items:*\n`;

    cartItems.forEach((item, index) => {
      message += `${index + 1}. *${item.name}* — Qty: ${item.qty} × ৳${item.price} = ৳${item.qty * item.price}\n`;
    });

    message += `\n💰 *Total Amount:* ৳${totalCartPrice}\n`;
    message += `--------------------------------\n`;
    message += `Please confirm my order!`;

    // Encode for URL and open WhatsApp
    const encodedMessage = encodeURIComponent(message);
    const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodedMessage}`;

    window.open(whatsappUrl, '_blank');

    // Clear cart & close modals after redirect
    setCart([]);
    setCartOpen(false);
    setCheckoutOpen(false);
    setCheckoutForm({ name: '', phone: '', address: '' });
  };

  return (
    <div className="min-h-screen bg-[#0a0f1d] text-slate-100 font-sans pb-36">
      {/* Bengali Stock Toast Warning Bar */}
      {stockToast && (
        <div className="fixed top-16 left-0 right-0 z-[110] max-w-sm mx-auto px-4 animate-bounce">
          <div className="bg-rose-600 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-2xl border border-rose-400 text-center backdrop-blur-md">
            ⚠️ {stockToast}
          </div>
        </div>
      )}

      {/* Header with Transparent Pink Logo */}
      <header className="sticky top-0 z-40 bg-[#0a0f1d]/90 backdrop-blur-md border-b border-slate-800/60 px-4 py-3">
        <div className="max-w-6xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-2">
            <picture>
              <source media={MOBILE_GRID} type="image/webp" srcSet={mobileLogo} />
              <img
                src="/logo-pink.png"
                alt="TrendTopia"
                width="941"
                height="265"
                className="h-10 w-auto object-contain"
              />
            </picture>
          </div>

          <div className="flex items-center gap-2">
            <button 
              onClick={openCart}
              className="bg-pink-600 hover:bg-pink-500 text-white font-bold px-4 py-2 rounded-full transition flex items-center gap-2 shadow-lg shadow-pink-900/40"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
              </svg>
              <span className="text-xs">Cart</span>
              <span className="bg-white/20 text-white text-[10px] px-2 py-0.5 rounded-full font-black">
                {totalCartItems}
              </span>
              <span className="text-xs font-black border-l border-white/20 pl-2">
                {live || !cart.length ? '৳' + totalCartPrice : '—'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Category Pills with Dynamic Design Counts */}
      <section className="max-w-6xl mx-auto px-4 mt-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none max-sm:[&::-webkit-scrollbar]:hidden">
          {categories.map(cat => {
            const count = getCategoryCount(cat);
            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`text-xs font-bold px-4 py-2 rounded-full whitespace-nowrap transition-all ${
                  selectedCategory === cat 
                    ? 'bg-pink-600 text-white shadow-lg shadow-pink-900/40' 
                    : 'bg-slate-900 text-slate-400 hover:bg-slate-800 border border-slate-800'
                }`}
              >
                {cat} <span className="opacity-70 text-[11px]">({count})</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Grid (In-Stock First) */}
      <main className="max-w-6xl mx-auto px-4 mt-4">
        {loading && !catalogError ? (
          <div className="text-center py-24 text-slate-500 text-xs font-semibold">
            Loading TrendTopia stencils...
          </div>
        ) : loading ? (
          <p role="alert" className="text-center py-20">Could not load the sticker catalog. Please refresh to try again.</p>
        ) : sortedAndFilteredProducts.length === 0 ? (
          <div className="text-center py-20 bg-slate-900/50 rounded-2xl border border-slate-800 text-slate-500 text-xs">
            No stencils found in this category.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {sortedAndFilteredProducts.map((product, index) => {
              const stock = getStock(product);
              const outOfStock = live && product.stock === 0;
              const orderable = live && stock > 0 && product.price > 0;

              return (
                <div key={product.id} className={`bg-[#111827] rounded-3xl border ${outOfStock ? 'border-rose-950/40 opacity-70' : 'border-slate-800/80'} overflow-hidden flex flex-col justify-between shadow-xl`}>
                  <div className="bg-slate-950 h-52 w-full relative overflow-hidden flex items-center justify-center">
                    {product.image ? (
                      <GridImage
                        key={product.mobile_image || product.image}
                        image={product.image}
                        mobileImage={product.mobile_image}
                        name={product.name}
                        priority={mobileGrid && index < 4}
                        lazy={mobileGrid && index >= 6}
                      />
                    ) : (
                      <span className="text-xs text-slate-700 font-bold">No Image</span>
                    )}
                    
                    <span className={`absolute top-2 right-2 text-[10px] font-bold px-2.5 py-1 rounded-full border shadow-sm ${
                      outOfStock
                        ? 'bg-rose-950/90 border-rose-800 text-rose-300'
                        : 'bg-slate-900/80 border-slate-700 text-slate-200 backdrop-blur-md'
                    }`}>
                      {!live ? (catalogError ? 'Stock unavailable' : 'Checking stock…') : product.stock === null ? 'Stock unavailable' : outOfStock ? 'Out of stock' : `${product.stock} left`}
                    </span>

                    {product.image && (
                      <button
                        onClick={() => setLightboxImage(product.image)}
                        className="absolute bottom-2.5 right-2.5 bg-slate-900/90 hover:bg-pink-600 text-slate-200 hover:text-white p-2 rounded-xl border border-slate-700 transition shadow-lg backdrop-blur-md"
                        title="Zoom Image"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                        </svg>
                      </button>
                    )}
                  </div>

                  <div className="p-3 text-center flex flex-col justify-between flex-grow gap-2">
                    <div>
                      <h3 className="text-base font-black text-slate-100">{product.name}</h3>
                      <div className="text-sm font-bold text-slate-200 mt-0.5 max-sm:min-h-6">
                        {!live ? (catalogError ? 'Price unavailable' : 'Checking price…') : product.price > 0 ? <><span className="text-pink-400 font-extrabold text-xs">৳ </span>
                        <span className="text-slate-100 font-black text-base">{product.price}</span>
                        <span className="text-slate-400 text-xs font-semibold"> টাকা পিস</span></> : 'Price unavailable'}
                      </div>
                    </div>

                    {!orderable ? (
                      <button
                        disabled
                        className="w-full text-xs font-bold py-2.5 rounded-full bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700 max-sm:border-0"
                      >
                        {outOfStock ? 'Sold out' : 'Ordering unavailable'}
                      </button>
                    ) : getCartQty(product.id) > 0 ? (
                      <div className="flex items-center justify-between bg-slate-900 rounded-full border border-slate-800 p-1">
                        <button
                          onClick={() => updateCartQty(product.id, -1)}
                          className="w-8 h-8 rounded-full bg-slate-800 text-slate-200 font-bold text-sm flex items-center justify-center"
                        >
                          −
                        </button>
                        <span className="text-xs font-black text-pink-400">{getCartQty(product.id)}</span>
                        <button
                          onClick={() => addToCart(product)}
                          className="w-8 h-8 rounded-full font-bold text-sm flex items-center justify-center bg-pink-600 text-white"
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <button 
                        onClick={() => addToCart(product)}
                        className="w-full bg-pink-600 hover:bg-pink-500 text-white text-xs font-black py-2.5 rounded-full transition shadow-lg shadow-pink-900/40"
                      >
                        ঝুড়িতে নিন
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Sticky Bottom Order Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-[#0a0f1d]/95 border-t border-slate-800/80 p-4 backdrop-blur-xl">
        <div className="max-w-md mx-auto space-y-2">
          {!ORDERING_PAUSED && live && (
            <>
              <div className="flex justify-between items-center text-xs font-bold">
                <span className="text-slate-300">
                  {meetsMinimum ? (
                    <span className="text-emerald-400">✓ Minimum order amount reached!</span>
                  ) : (
                    <>Add <span className="text-pink-500 font-black">৳{amountNeeded}</span> more to order</>
                  )}
                </span>
                <span className="text-slate-400 text-[11px]">{progressPercent}%</span>
              </div>

              <div className="h-1.5 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                <div
                  className="h-full bg-pink-600 rounded-full transition-all duration-300 shadow-sm shadow-pink-500"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

            </>
          )}

          <button
            onClick={tryCheckout}
            disabled={!canCheckout}
            className={`w-full py-3 rounded-2xl text-xs font-black transition shadow-xl ${
              canCheckout
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-900/50 flex items-center justify-center gap-2'
                : 'bg-slate-900 text-slate-500 cursor-not-allowed border border-slate-800'
            }`}
          >
            {ORDERING_PAUSED ? ORDERING_PAUSED_LABEL : canCheckout ? (
              <>
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-2.972-1.49-4.925-2.668-6.89-6.071-.143-.245-.015-.378.107-.502.11-.11.248-.297.372-.446.124-.149.165-.248.248-.415.083-.166.041-.314-.025-.443-.066-.13-.57-1.382-.782-1.892-.207-.507-.417-.438-.57-.445-.148-.007-.317-.007-.487-.007s-.444.063-.676.314c-.232.251-.89 869-.89 2.12s.913 2.46 1.04 2.633c.128 1.732 3.456 5.281 7.498 7.403 4.453 2.348 4.453 1.565 5.256 1.466.803-.099 2.595-1.059 2.962-2.083.367-1.024.367-1.901.258-2.083z"/>
                </svg>
                WhatsApp-এ অর্ডার করুন →
              </>
            ) : (
              `Min Order ৳${MIN_ORDER_AMOUNT} Required`
            )}
          </button>
        </div>
      </div>

      {/* Cart Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
          <button
            className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
            onClick={() => {
              setCartOpen(false);
              setCheckoutOpen(false);
            }}
            aria-label="Close cart"
          />
          <div className="relative w-full max-w-lg max-h-[88vh] overflow-y-auto bg-[#111827] border border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 m-0 sm:m-4">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-black text-white flex items-center gap-2">
                <svg className="w-4 h-4 text-pink-500" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                </svg>
                {checkoutOpen ? 'WhatsApp Checkout' : 'Your cart'}
              </h2>
              <button
                onClick={() => {
                  setCartOpen(false);
                  setCheckoutOpen(false);
                }}
                className="text-xs font-bold text-slate-400 hover:text-white px-2 py-1"
              >
                Close
              </button>
            </div>

            {!live ? (
              <p role="status" className="py-8 text-center">{catalogError ? 'Stock unavailable. Your cart is saved.' : 'Checking prices and stock…'}</p>
            ) : checkoutOpen ? (
              <form onSubmit={handleWhatsAppCheckout} className="space-y-3">
                <p className="text-xs text-slate-400">
                  {totalCartItems} items · Total <span className="text-pink-400 font-black">৳{totalCartPrice}</span>
                </p>
                <div>
                  <label className="text-[10px] text-slate-400 font-bold block mb-1">আপনার নাম (Your Name):</label>
                  <input
                    type="text"
                    placeholder="e.g. Md Shahadat"
                    value={checkoutForm.name}
                    onChange={(e) => setCheckoutForm(f => ({ ...f, name: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 font-bold block mb-1">মোবাইল নম্বর (Phone Number):</label>
                  <input
                    type="tel"
                    placeholder="e.g. 017XXXXXXXX"
                    value={checkoutForm.phone}
                    onChange={(e) => setCheckoutForm(f => ({ ...f, phone: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 font-bold block mb-1">ডেলিভারি ঠিকানা (Delivery Address):</label>
                  <textarea
                    placeholder="Village/Area, Upazila, District"
                    rows={3}
                    value={checkoutForm.address}
                    onChange={(e) => setCheckoutForm(f => ({ ...f, address: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 resize-none"
                  />
                </div>
                {checkoutError && (
                  <p className="text-[11px] text-rose-400 font-semibold">{checkoutError}</p>
                )}
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCheckoutOpen(false)}
                    className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold py-3 rounded-xl border border-slate-700 transition"
                  >
                    Back to cart
                  </button>
                  <button
                    type="submit"
                    disabled={ORDERING_PAUSED}
                    className="flex-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-3 px-4 rounded-xl shadow-lg shadow-emerald-900/40 transition flex items-center justify-center gap-2"
                  >
                    {ORDERING_PAUSED ? ORDERING_PAUSED_LABEL : 'Send to WhatsApp 💬'}
                  </button>
                </div>
              </form>
            ) : cart.length === 0 ? (
              <p className="text-center py-10 text-xs text-slate-500">Your cart is empty.</p>
            ) : (
              <>
                <div className="space-y-3">
                  {cartItems.map(item => (
                    <div key={item.id} className="flex gap-3 bg-slate-950/60 border border-slate-800 rounded-2xl p-3 items-center">
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-900 shrink-0 relative group">
                        {item.image ? (
                          <>
                            <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                            <button
                              onClick={() => setLightboxImage(item.image)}
                              className="absolute inset-0 bg-slate-950/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                              title="Zoom Image"
                            >
                              <svg className="w-4 h-4 text-pink-400" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                              </svg>
                            </button>
                          </>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[9px] text-slate-600">No img</div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-100 truncate">{item.name}</h3>
                          <span className="text-sm font-black text-pink-400 shrink-0">৳{(Number(item.price) || 0) * item.qty}</span>
                        </div>
                        <p className="text-[10px] text-slate-500">৳{item.price} each</p>
                        <div className="flex items-center justify-between mt-2">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => updateCartQty(item.id, -1)}
                              className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-sm font-bold flex items-center justify-center"
                            >
                              −
                            </button>
                            <span className="text-xs font-black w-5 text-center">{item.qty}</span>
                            <button
                              onClick={() => updateCartQty(item.id, 1)}
                              className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-sm font-bold flex items-center justify-center"
                            >
                              +
                            </button>
                          </div>
                          <button
                            onClick={() => removeFromCart(item.id)}
                            className="text-[10px] font-bold text-rose-400 hover:text-rose-300"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-4 border-t border-slate-800">
                  <div className="flex justify-between text-sm font-bold mb-1">
                    <span className="text-slate-400">Subtotal</span>
                    <span className="text-pink-400">৳{totalCartPrice}</span>
                  </div>
                  {!ORDERING_PAUSED && <p className="text-[10px] text-slate-500 mb-3">Minimum order ৳{MIN_ORDER_AMOUNT}</p>}
                  <div className="flex gap-2">
                    <button
                      onClick={clearCart}
                      className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold py-2.5 rounded-xl border border-slate-700"
                    >
                      Clear cart
                    </button>
                    <button
                      onClick={tryCheckout}
                      disabled={!canCheckout}
                      className={`flex-[2] text-xs font-bold py-2.5 rounded-xl transition ${
                        canCheckout
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/40'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                      }`}
                    >
                      {ORDERING_PAUSED ? ORDERING_PAUSED_LABEL : canCheckout ? 'WhatsApp Checkout →' : `Need ৳${amountNeeded} more`}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Lightbox Image Zoom Modal */}
      {lightboxImage && (
        <div 
          className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-3xl max-h-[90vh] overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl p-2">
            <button
              onClick={() => setLightboxImage(null)}
              className="absolute top-4 right-4 z-10 bg-slate-950/80 hover:bg-pink-600 text-slate-200 hover:text-white w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm border border-slate-700 transition shadow-lg"
            >
              ✕
            </button>
            <img 
              src={lightboxImage} 
              alt="Zoomed Stencil" 
              className="w-full h-full max-h-[82vh] object-contain rounded-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
