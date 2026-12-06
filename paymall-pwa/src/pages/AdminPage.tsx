import React, { useEffect, useRef, useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { PurchasesPanel } from '../components/admin/PurchasesPanel';
import { OrdersAdminPanel } from '../components/admin/OrdersAdminPanel';
import { ReportsDashboardPanel } from '../components/admin/ReportsDashboardPanel';
import { VoicePilotPanel } from '../components/admin/VoicePilotPanel';
import { CategoryTile } from '../components/templates/CategoryTile';
import { CouponCard } from '../components/templates/CouponCard';
import { MartCard } from '../components/templates/MartCard';
import { ProductCard } from '../components/templates/ProductCard';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';
import { fileToCompressedDataUrl } from '../lib/imageCache';
import {
  addCatalogItemToStore,
  CatalogSearchResult,
  createCatalogProduct,
  deleteCatalogItem,
  lookupCatalogBarcode,
  patchCatalogItem,
  searchSharedCatalog,
} from '../lib/shopApi';
import {
  AnalyzedImageResult,
  Category,
  Mart,
  OfferCoupon,
  Product,
  ShoppingMode,
} from '../types/grocery';

type AdminTab =
  | 'dashboard'
  | 'orders'
  | 'voice-pilot'
  | 'products'
  | 'purchases'
  | 'marts'
  | 'categories'
  | 'offers'
  | 'sync';

const OFFER_GRADIENTS = [
  { label: 'Cobalt Blue', value: 'linear-gradient(135deg, #1D4ED8 0%, #1E3A8A 100%)' },
  { label: 'Emerald Green', value: 'linear-gradient(135deg, #047857 0%, #064E3B 100%)' },
  { label: 'Coral Orange', value: 'linear-gradient(135deg, #C2410C 0%, #7C2D12 100%)' },
  { label: 'Royal Violet', value: 'linear-gradient(135deg, #7C3AED 0%, #4C1D95 100%)' },
];

export const AdminPage: React.FC = () => {
  const {
    database,
    goBack,
    navigate,
    upsertProduct,
    deleteProduct,
    upsertMart,
    deleteMart,
    upsertCategory,
    deleteCategory,
    upsertOffer,
    deleteOffer,
    isOnline,
    simulatedOffline,
    setSimulatedOffline,
    syncQueue,
    syncStatus,
    lastSyncError,
    cachedImageCount,
    syncNow,
    refreshImageCache,
    geminiPrefill,
    setGeminiPrefill,
    showToast,
    authStatus,
    meProfile,
    roleLabel,
    signOut,
    canAccessAdmin,
    isVerifyingAdminAccess,
    isMasterAdmin,
    isBusinessUser,
    businessStoreId,
    refreshLiveCatalog,
    signInWithEmail,
    authLoading,
    authError,
    clearAuthError,
  } = usePayMall();

  const [tab, setTab] = useState<AdminTab>('voice-pilot');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiFileRef = useRef<HTMLInputElement | null>(null);

  // Live Catalog Search & Low Stock Controls (for business users)
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [sharedQuery, setSharedQuery] = useState('');
  const [sharedResults, setSharedResults] = useState<CatalogSearchResult[]>([]);
  const [sharedSearching, setSharedSearching] = useState(false);
  const [catalogBusy, setCatalogBusy] = useState(false);

  // Product Form State
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodMartId, setProdMartId] = useState(
    (!isMasterAdmin && businessStoreId) ? businessStoreId : (database.marts[0]?.id ?? 'mart-fresh')
  );

  const scopedMarts =
    isMasterAdmin || !businessStoreId
      ? database.marts
      : database.marts.filter((m) => m.id === businessStoreId);
  const scopedProducts =
    isMasterAdmin || !businessStoreId
      ? database.products
      : database.products.filter((p) => p.martId === businessStoreId);

  useEffect(() => {
    if (!isMasterAdmin && businessStoreId && prodMartId !== businessStoreId) {
      setProdMartId(businessStoreId);
    }
  }, [businessStoreId, isMasterAdmin, prodMartId]);

  useEffect(() => {
    if (
      !isMasterAdmin &&
      (tab === 'marts' || tab === 'categories' || tab === 'offers' || tab === 'sync')
    ) {
      setTab('voice-pilot');
    }
  }, [isMasterAdmin, tab]);
  const [prodCategoryId, setProdCategoryId] = useState(
    database.categories[0]?.id ?? 'cat-fruits'
  );
  const [prodName, setProdName] = useState('');
  const [prodBrand, setProdBrand] = useState('');
  const [prodWeight, setProdWeight] = useState('500g');
  const [prodPrice, setProdPrice] = useState('79');
  const [prodMrp, setProdMrp] = useState('99');
  const [prodBarcode, setProdBarcode] = useState('');
  const [prodAisle, setProdAisle] = useState('Aisle 2');
  const [prodStock, setProdStock] = useState('25');
  const [prodMode, setProdMode] = useState<ShoppingMode | 'both'>('both');
  const [prodImage, setProdImage] = useState(IMG.apples);
  const [prodIngredients, setProdIngredients] = useState(
    'Freshly sourced quality grocery product.'
  );

  // Apply Gemini prefill if sent from ScanPage
  useEffect(() => {
    if (!geminiPrefill) return;
    setTab('products');
    setEditingProductId(null);
    setProdName(geminiPrefill.productName || '');
    setProdBrand(geminiPrefill.brand || 'Fresh Pick');
    setProdWeight(geminiPrefill.estimatedWeight || '250g');
    setProdPrice(String(geminiPrefill.estimatedPriceInr || 49));
    setProdMrp(String(geminiPrefill.estimatedMrpInr || 65));
    setProdBarcode(
      geminiPrefill.detectedBarcode || `890${Math.floor(1000000000 + Math.random() * 8999999999)}`
    );
    setProdIngredients(geminiPrefill.nutritionOrIngredients || geminiPrefill.description || '');
    if (geminiPrefill.imageDataUrl) {
      setProdImage(geminiPrefill.imageDataUrl);
    }
    const matchedCat = database.categories.find((c) =>
      c.name.toLowerCase().includes((geminiPrefill.categorySuggestion || '').toLowerCase())
    );
    if (matchedCat) setProdCategoryId(matchedCat.id);
    setGeminiPrefill(null);
  }, [database.categories, geminiPrefill, setGeminiPrefill]);

  // Mart Form State
  const [editingMartId, setEditingMartId] = useState<string | null>(null);
  const [martName, setMartName] = useState('');
  const [martMode, setMartMode] = useState<ShoppingMode>('instore');
  const [martLocation, setMartLocation] = useState('Green Glen Layout, Bangalore');
  const [martRating, setMartRating] = useState('4.6');
  const [martEtaOrDist, setMartEtaOrDist] = useState('1.4 km');
  const [martDiscount, setMartDiscount] = useState('25%');
  const [martHighlight, setMartHighlight] = useState('Best offers');
  const [martImage, setMartImage] = useState(IMG.freshMart);

  // Category Form State
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catAisle, setCatAisle] = useState('Aisle 2');
  const [catEta, setCatEta] = useState('20 min');
  const [catMode, setCatMode] = useState<ShoppingMode | 'both'>('both');
  const [catImage, setCatImage] = useState(IMG.catFruits);

  // Offer Form State
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [offerCode, setOfferCode] = useState('');
  const [offerTitle, setOfferTitle] = useState('');
  const [offerSubtitle, setOfferSubtitle] = useState('');
  const [offerBadge, setOfferBadge] = useState('15% OFF');
  const [offerType, setOfferType] = useState<'percent' | 'flat' | 'free_delivery'>('percent');
  const [offerValue, setOfferValue] = useState('15');
  const [offerMinOrder, setOfferMinOrder] = useState('99');
  const [offerGradient, setOfferGradient] = useState(OFFER_GRADIENTS[0].value);
  const [offerCategory, setOfferCategory] = useState<OfferCoupon['category']>('Coupons');

  const previewProduct: Product = {
    id: editingProductId ?? 'preview-prod',
    martId: prodMartId,
    categoryId: prodCategoryId,
    name: prodName.trim() || 'Organic Hass Avocados',
    brand: prodBrand.trim() || 'FarmDirect',
    weight: prodWeight.trim() || '500g',
    price: Math.max(1, Number(prodPrice) || 79),
    mrp: Math.max(Number(prodPrice) || 79, Number(prodMrp) || 99),
    unitPriceLabel: `₹${Number(prodPrice) || 79} / ${prodWeight || 'pack'}`,
    image: prodImage || IMG.apples,
    barcode: prodBarcode.trim() || '8901119990001',
    aisle: prodAisle.trim() || 'Aisle 2',
    sectionName:
      database.categories.find((c) => c.id === prodCategoryId)?.name ?? 'Grocery Section',
    stockCount: Math.max(0, Number(prodStock) || 0),
    inStock: (Number(prodStock) || 0) > 0,
    mode: prodMode,
    etaLabel: 'Express • 20 min',
    productType:
      database.categories.find((c) => c.id === prodCategoryId)?.name ?? 'Grocery',
    ingredients: prodIngredients.trim() || 'Fresh grocery item.',
  };

  const previewMart: Mart = {
    id: editingMartId ?? 'preview-mart',
    name: martName.trim() || 'Green Valley Mart',
    mode: martMode,
    image: martImage || IMG.freshMart,
    rating: Math.min(5, Math.max(1, Number(martRating) || 4.5)),
    reviewCountLabel: '320',
    distanceKm: martMode === 'instore' ? martEtaOrDist || '1.4 km' : undefined,
    etaLabel: martMode === 'online' ? martEtaOrDist || '20 min' : 'Open',
    discountBadge: martDiscount.trim() || '25%',
    discountSubLabel: 'UP TO',
    highlightText: martHighlight.trim() || 'Best offers',
    highlightIcon: martMode === 'online' ? 'local_shipping' : 'verified',
    isOpen: true,
    aisleRange: 'Aisle 1–8',
    locationLabel: martLocation.trim() || 'Green Glen Layout, Bangalore',
  };

  const previewCategory: Category = {
    id: editingCatId ?? 'preview-cat',
    name: catName.trim() || 'Bakery',
    image: catImage || IMG.catSnacks,
    aisle: catAisle.trim() || 'Aisle 2',
    etaLabel: catEta.trim() || '20 min',
    mode: catMode,
  };

  const previewOffer: OfferCoupon = {
    id: editingOfferId ?? 'preview-offer',
    code: (offerCode.trim() || 'SAVE15').toUpperCase(),
    title: offerTitle.trim() || 'Save 15%',
    subtitle: offerSubtitle.trim() || 'On orders above ₹99',
    badgeLabel: offerBadge.trim() || '15% OFF',
    discountType: offerType,
    discountValue: Math.max(0, Number(offerValue) || 15),
    maxDiscount: offerType === 'percent' ? 120 : undefined,
    minOrderAmount: Math.max(0, Number(offerMinOrder) || 0),
    gradient: offerGradient,
    icon: offerType === 'free_delivery' ? 'local_shipping' : 'percent',
    category: offerCategory,
    mode: 'both',
  };

  const handleImageFileUpload = async (
    file: File | undefined,
    setter: (dataUrl: string) => void
  ) => {
    if (!file) return;
    const { dataUrl } = await fileToCompressedDataUrl(file, 480);
    setter(dataUrl);
    showToast('Photo loaded & cached locally');
  };

  const handleGeminiAutofill = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiError(null);
    setAiLoading(true);

    try {
      const { dataUrl, mimeType } = await fileToCompressedDataUrl(file, 768);
      setProdImage(dataUrl);

      const resp = await fetch('/api/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
      });

      const payload = (await resp.json()) as {
        result?: AnalyzedImageResult;
        error?: string;
      };

      if (!resp.ok || !payload.result) {
        setAiError(payload.error || 'Gemini image analysis failed.');
      } else {
        const r = payload.result;
        if (r.productName) setProdName(r.productName);
        if (r.brand) setProdBrand(r.brand);
        if (r.estimatedWeight) setProdWeight(r.estimatedWeight);
        if (r.estimatedPriceInr) setProdPrice(String(r.estimatedPriceInr));
        if (r.estimatedMrpInr) setProdMrp(String(r.estimatedMrpInr));
        if (r.detectedBarcode) setProdBarcode(r.detectedBarcode);
        if (r.nutritionOrIngredients || r.description) {
          setProdIngredients(r.nutritionOrIngredients || r.description);
        }
        const matchedCat = database.categories.find((c) =>
          c.name.toLowerCase().includes((r.categorySuggestion || '').toLowerCase())
        );
        if (matchedCat) setProdCategoryId(matchedCat.id);
        showToast(`Autofilled "${r.productName}" from photo`);
      }
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach server');
    } finally {
      setAiLoading(false);
      e.target.value = '';
    }
  };

  const handleSharedCatalogSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const term = sharedQuery.trim();
    if (!term) return;
    setSharedSearching(true);
    try {
      const isBarcode = /^[A-Za-z0-9-]{4,32}$/.test(term) && /\d{4,}/.test(term);
      if (isBarcode) {
        const res = await lookupCatalogBarcode(term);
        if (!res.ok) {
          showToast(res.error || 'Barcode lookup failed');
          setSharedResults([]);
        } else if (res.data?.product) {
          const p = res.data.product;
          setSharedResults([
            {
              ...p,
              score: 1,
              in_store: Boolean(res.data.in_store),
              store_price: res.data.in_store?.price ?? null,
            },
          ]);
        } else {
          setSharedResults([]);
          showToast('No shared catalog product found for that barcode');
        }
      } else {
        const res = await searchSharedCatalog(term);
        if (!res.ok) {
          showToast(res.error || 'Search failed');
          setSharedResults([]);
        } else {
          setSharedResults(res.data?.results ?? []);
        }
      }
    } finally {
      setSharedSearching(false);
    }
  };

  const handleQuickAddShared = async (item: CatalogSearchResult) => {
    setCatalogBusy(true);
    try {
      const price = item.store_price ?? Math.max(1, Number(prodPrice) || 20);
      const res = await addCatalogItemToStore({
        product_id: item.product_id,
        price,
        quantity: Math.max(0, Number(prodStock) || 10),
      });
      if (!res.ok) {
        showToast(res.error || 'Could not add item to store');
        return;
      }
      await refreshLiveCatalog();
      showToast(`Added ${item.name} to your store`);
      setSharedResults((prev) =>
        prev.map((r) =>
          r.product_id === item.product_id ? { ...r, in_store: true, store_price: price } : r
        )
      );
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodName.trim()) {
      showToast('Product name is required');
      return;
    }

    if (isBusinessUser && isOnline) {
      setCatalogBusy(true);
      try {
        if (editingProductId) {
          const res = await patchCatalogItem(editingProductId, {
            price: Math.max(0, Number(prodPrice) || 0),
            set_quantity: Math.max(0, Number(prodStock) || 0),
          });
          if (!res.ok) {
            showToast(res.error || 'Could not update store product');
            return;
          }
          await refreshLiveCatalog();
          showToast(`Updated ${prodName.trim()} in live catalog`);
        } else {
          const categoryLabel =
            database.categories.find((c) => c.id === prodCategoryId)?.name ?? 'Grocery';
          const res = await createCatalogProduct({
            name: prodName.trim(),
            barcode: prodBarcode.trim() || undefined,
            category: categoryLabel,
            unit: prodWeight.trim() || 'pcs',
            image_url: prodImage.startsWith('http') ? prodImage : undefined,
            add_to_store: {
              price: Math.max(0, Number(prodPrice) || 0),
              quantity: Math.max(0, Number(prodStock) || 0),
            },
          });
          if (!res.ok) {
            showToast(res.error || 'Could not create product in catalog');
            return;
          }
          await refreshLiveCatalog();
          showToast(`Saved ${prodName.trim()} to live catalog`);
        }
        setEditingProductId(null);
        setProdName('');
        setProdBrand('');
        setProdBarcode('');
      } finally {
        setCatalogBusy(false);
      }
      return;
    }

    const id = editingProductId ?? `prod-${Date.now()}`;
    upsertProduct({ ...previewProduct, id });
    setEditingProductId(null);
    setProdName('');
    setProdBrand('');
    setProdBarcode('');
  };

  const handleDeleteProduct = async (p: Product) => {
    if (isBusinessUser && isOnline) {
      setCatalogBusy(true);
      try {
        const res = await deleteCatalogItem(p.id);
        if (!res.ok) {
          showToast(res.error || 'Could not remove product');
          return;
        }
        await refreshLiveCatalog();
        showToast(`Removed ${p.name} from your store`);
      } finally {
        setCatalogBusy(false);
      }
      return;
    }
    deleteProduct(p.id);
  };

  const handleSaveMart = (e: React.FormEvent) => {
    e.preventDefault();
    if (!martName.trim()) {
      showToast('Mart name is required');
      return;
    }
    const id = editingMartId ?? `mart-${Date.now()}`;
    upsertMart({ ...previewMart, id });
    setEditingMartId(null);
    setMartName('');
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) {
      showToast('Category name is required');
      return;
    }
    const id = editingCatId ?? `cat-${Date.now()}`;
    upsertCategory({ ...previewCategory, id });
    setEditingCatId(null);
    setCatName('');
  };

  const handleSaveOffer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerCode.trim() || !offerTitle.trim()) {
      showToast('Coupon code and title are required');
      return;
    }
    const id = editingOfferId ?? `offer-${Date.now()}`;
    upsertOffer({ ...previewOffer, id });
    setEditingOfferId(null);
    setOfferCode('');
    setOfferTitle('');
    setOfferSubtitle('');
  };

  if (isVerifyingAdminAccess) {
    return (
      <MobileShell>
        <main className="px-4 py-16 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-12 h-12 rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center">
            <span
              className="w-5 h-5 rounded-full border-2 border-light-secondary/30 border-t-light-secondary animate-spin"
              aria-hidden="true"
            />
          </div>
          <h1 className="font-headline text-title-lg text-light-secondary">
            Verifying Permissions
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant max-w-[280px]">
            Checking your account role before opening the Admin Panel...
          </p>
        </main>
      </MobileShell>
    );
  }

  if (!canAccessAdmin) {
    if (authStatus !== 'authenticated') {
      return (
        <MobileShell>
          <main className="px-4 py-10 flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-light-surface-container-low border border-light-outline-variant text-light-secondary flex items-center justify-center">
              <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
                mic
              </span>
            </div>
            <div className="text-center flex flex-col gap-1">
              <h1 className="font-headline text-headline-md text-light-secondary">
                Store Admin & Voice Pilot
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant max-w-[300px]">
                Sign in with your Store Owner or Staff account to open the Voice Pilot console.
              </p>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                clearAuthError();
                if (!adminEmail.trim() || !adminPassword) return;
                await signInWithEmail(adminEmail.trim(), adminPassword);
              }}
              className="w-full max-w-[340px] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Email
                </span>
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="owner@paymall.in"
                  className="w-full rounded-lg border border-light-outline-variant bg-light-surface-container-low px-3 py-2 font-body text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Password
                </span>
                <input
                  type="password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-light-outline-variant bg-light-surface-container-low px-3 py-2 font-body text-body-sm"
                />
              </label>
              {authError ? (
                <p className="font-body text-body-sm text-light-error">{authError}</p>
              ) : null}
              <button
                type="submit"
                disabled={authLoading}
                className="w-full rounded-full bg-light-secondary text-light-on-secondary py-2.5 font-label text-label-md font-bold disabled:opacity-50"
              >
                {authLoading ? 'Signing in...' : 'Sign In to Admin'}
              </button>
              <button
                type="button"
                onClick={() => navigate('home')}
                className="w-full rounded-full border border-light-outline-variant py-2 font-label text-label-sm text-light-on-surface-variant"
              >
                Back to Storefront
              </button>
            </form>
          </main>
        </MobileShell>
      );
    }

    return (
      <MobileShell>
        <main className="px-4 py-12 flex flex-col items-center justify-center text-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-light-error-container text-light-on-error-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
              lock
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="font-headline text-headline-md text-light-secondary">
              Admin Access Restricted
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant max-w-[300px]">
              The Admin Panel can only be accessed by accounts with Store Owner or Staff roles.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2.5 font-label text-label-md font-bold"
            >
              Back to Storefront
            </button>
          </div>
        </main>
      </MobileShell>
    );
  }

  return (
    <MobileShell>
      {/* Top Bar */}
      <header className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 bg-light-surface-container-lowest border-b border-light-outline-variant">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back"
            className="w-9 h-9 rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-secondary shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <div className="min-w-0">
            <h1 className="font-headline text-headline-md text-light-secondary truncate">
              Admin Panel
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant truncate">
              {authStatus === 'authenticated'
                ? `${roleLabel}${meProfile?.business?.store?.name ? ` • ${meProfile.business.store.name}` : ''}`
                : 'Dynamic template studio & sync'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="rounded-full bg-light-primary text-light-on-primary px-3 py-1.5 font-label text-label-sm font-bold shrink-0"
          >
            View Store
          </button>
          {authStatus === 'authenticated' ? (
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="w-8 h-8 rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-secondary hover:bg-light-error-container hover:text-light-on-error-container"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                logout
              </span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Admin Section Tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
        className="px-4 py-3 flex items-center gap-2 overflow-x-auto no-scrollbar"
      >
        {(
          [
            { id: 'voice-pilot', label: 'Voice Pilot' },
            { id: 'dashboard', label: 'Dashboard' },
            { id: 'orders', label: 'Orders' },
            { id: 'products', label: `Products (${scopedProducts.length})` },
            { id: 'purchases', label: 'Purchases' },
            ...(isMasterAdmin
              ? ([
                  { id: 'marts', label: `Marts (${database.marts.length})` },
                  { id: 'categories', label: `Categories (${database.categories.length})` },
                  { id: 'offers', label: `Offers (${database.offers.length})` },
                  { id: 'sync', label: `Sync Queue (${syncQueue.length})` },
                ] as const)
              : []),
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 font-label text-label-md border transition-colors ${
              tab === item.id
                ? 'bg-light-secondary text-light-on-secondary border-light-secondary font-bold'
                : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <main className="px-4 flex flex-col gap-5 pb-6">
        {tab === 'dashboard' ? <ReportsDashboardPanel /> : null}
        {tab === 'orders' ? <OrdersAdminPanel /> : null}
        {tab === 'voice-pilot' ? <VoicePilotPanel /> : null}
        {tab === 'purchases' ? <PurchasesPanel /> : null}

        {/* PRODUCTS TAB */}
        {tab === 'products' ? (
          <>
            <form
              onSubmit={handleSaveProduct}
              className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-title-lg text-light-secondary">
                  {editingProductId ? 'Edit Product Template' : 'Add New Product'}
                </h2>
                <button
                  type="button"
                  onClick={() => aiFileRef.current?.click()}
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1 rounded-full bg-light-primary text-light-on-primary px-3 py-1 font-label text-label-sm font-bold"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    auto_awesome
                  </span>
                  <span>{aiLoading ? 'Analyzing...' : 'Autofill Photo'}</span>
                </button>
                <input
                  ref={aiFileRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleGeminiAutofill(e)}
                  className="hidden"
                />
              </div>

              {aiError ? (
                <div className="rounded-md bg-light-error-container text-light-on-error-container p-2.5 text-body-sm">
                  {aiError}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Store / Mart</span>
                  <select
                    value={prodMartId}
                    disabled={!isMasterAdmin && Boolean(businessStoreId)}
                    onChange={(e) => setProdMartId(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm bg-white disabled:opacity-70"
                  >
                    {scopedMarts.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.mode})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Category</span>
                  <select
                    value={prodCategoryId}
                    onChange={(e) => setProdCategoryId(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm bg-white"
                  >
                    {database.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1 text-label-sm">
                <span>Product Name</span>
                <input
                  type="text"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="e.g. Organic Hass Avocados"
                  className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  required
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Brand</span>
                  <input
                    type="text"
                    value={prodBrand}
                    onChange={(e) => setProdBrand(e.target.value)}
                    placeholder="e.g. FarmDirect"
                    className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Pack Weight</span>
                  <input
                    type="text"
                    value={prodWeight}
                    onChange={(e) => setProdWeight(e.target.value)}
                    placeholder="e.g. 500g"
                    className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Price (₹)</span>
                  <input
                    type="number"
                    min="1"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                    required
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>MRP (₹)</span>
                  <input
                    type="number"
                    min="1"
                    value={prodMrp}
                    onChange={(e) => setProdMrp(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                    required
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Stock Qty</span>
                  <input
                    type="number"
                    min="0"
                    value={prodStock}
                    onChange={(e) => setProdStock(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                    required
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Aisle</span>
                  <input
                    type="text"
                    value={prodAisle}
                    onChange={(e) => setProdAisle(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Barcode</span>
                  <input
                    type="text"
                    value={prodBarcode}
                    onChange={(e) => setProdBarcode(e.target.value)}
                    placeholder="890..."
                    className="rounded-md border border-light-outline-variant px-3 py-2 font-mono text-body-sm"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-end">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Mode Availability</span>
                  <select
                    value={prodMode}
                    onChange={(e) => setProdMode(e.target.value as ShoppingMode | 'both')}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm bg-white"
                  >
                    <option value="both">In-store &amp; Online</option>
                    <option value="instore">In-store Only</option>
                    <option value="online">Online Only</option>
                  </select>
                </label>

                <label className="rounded-md border border-light-outline-variant px-3 py-2 text-label-sm text-center bg-light-surface-container-low cursor-pointer hover:bg-light-surface-container">
                  <span>Upload Image (Offline)</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleImageFileUpload(e.target.files?.[0], setProdImage)}
                    className="hidden"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-label-sm">
                <span>Image URL</span>
                <input
                  type="text"
                  value={prodImage}
                  onChange={(e) => setProdImage(e.target.value)}
                  className="rounded-md border border-light-outline-variant px-3 py-2 text-body-sm"
                />
              </label>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { label: 'Apples', url: IMG.apples },
                  { label: 'Bananas', url: IMG.bananas },
                  { label: 'Oranges', url: IMG.oranges },
                  { label: 'Eggs', url: IMG.eggs },
                  { label: 'Snacks', url: IMG.kurkure },
                  { label: 'Noodles', url: IMG.maggi },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setProdImage(preset.url)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-label border ${
                      prodImage === preset.url
                        ? 'bg-light-primary border-success/40 text-light-on-primary font-semibold'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Live Reusable Template Preview */}
              <div className="pt-2 border-t border-light-surface-container">
                <div className="font-label text-label-sm text-light-on-surface-variant uppercase mb-2">
                  Live Reusable ProductCard Preview
                </div>
                <div className="max-w-[200px]">
                  <ProductCard product={previewProduct} mode={prodMode === 'online' ? 'online' : 'instore'} />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                {editingProductId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProductId(null);
                      setProdName('');
                    }}
                    className="rounded-full border border-light-outline-variant px-4 py-2.5 font-label text-label-md"
                  >
                    Cancel Edit
                  </button>
                ) : null}
                <button
                  type="submit"
                  disabled={catalogBusy}
                  className="flex-1 rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-5 font-label text-label-lg font-bold disabled:opacity-60"
                >
                  {catalogBusy
                    ? 'Saving...'
                    : editingProductId
                      ? 'Update Product'
                      : 'Save Product to Catalog'}
                </button>
              </div>
            </form>

            {/* Shared Catalog Search & Barcode Lookup (Live Business Mode) */}
            {isBusinessUser ? (
              <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md text-light-secondary">
                    Shared Catalog Search &amp; Barcode Lookup
                  </h2>
                  <button
                    type="button"
                    onClick={() => void refreshLiveCatalog()}
                    className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-2.5 py-1 font-label text-label-sm"
                  >
                    Refresh
                  </button>
                </div>
                <form onSubmit={handleSharedCatalogSearch} className="flex items-center gap-2">
                  <input
                    type="search"
                    value={sharedQuery}
                    onChange={(e) => setSharedQuery(e.target.value)}
                    placeholder="Product name or barcode (e.g. 9000000000011)"
                    className="flex-1 rounded-lg border border-light-outline-variant px-3 py-2 text-body-sm"
                  />
                  <button
                    type="submit"
                    disabled={sharedSearching}
                    className="rounded-full bg-light-secondary text-light-on-secondary px-4 py-2 font-label text-label-sm font-bold shrink-0"
                  >
                    {sharedSearching ? '...' : 'Find'}
                  </button>
                </form>

                {sharedResults.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {sharedResults.map((item) => (
                      <div
                        key={item.product_id}
                        className="rounded-lg bg-light-surface-container-low p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-title text-label-lg text-light-secondary font-semibold truncate">
                            {item.name}
                          </div>
                          <div className="font-body text-body-sm text-light-on-surface-variant truncate">
                            {item.category || 'Grocery'} • {item.unit}
                            {item.barcode ? ` • ${item.barcode}` : ''}
                          </div>
                        </div>
                        {item.in_store ? (
                          <span className="shrink-0 rounded-full bg-light-primary text-light-on-primary px-2.5 py-1 font-label text-[11px] font-bold">
                            In Store (₹{item.store_price ?? 0})
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={catalogBusy}
                            onClick={() => void handleQuickAddShared(item)}
                            className="shrink-0 rounded-full bg-light-secondary text-light-on-secondary px-3 py-1 font-label text-label-sm font-bold"
                          >
                            + Add
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Existing Products List */}
            <section className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-title-lg text-light-secondary">
                  Inventory Catalog ({scopedProducts.length})
                </h2>
                {isBusinessUser ? (
                  <button
                    type="button"
                    onClick={() => setLowStockOnly((prev) => !prev)}
                    className={`rounded-full px-3 py-1 font-label text-label-sm border ${
                      lowStockOnly
                        ? 'bg-discount-gold text-on-discount-gold border-discount-gold font-bold'
                        : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant'
                    }`}
                  >
                    {lowStockOnly ? 'Low Stock Only' : 'Filter Low Stock'}
                  </button>
                ) : null}
              </div>
              {scopedProducts
                .filter((p) => (!lowStockOnly ? true : p.isLowStock || p.stockCount <= (p.lowStockLevel ?? 5)))
                .map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-title text-title-md text-light-secondary font-semibold truncate">
                        {p.name}
                      </span>
                      {p.isLowStock ? (
                        <span className="shrink-0 rounded-full bg-discount-gold text-on-discount-gold px-2 py-0.5 font-label text-[10px] font-bold">
                          Low stock
                        </span>
                      ) : null}
                    </div>
                    <div className="font-body text-body-sm text-light-on-surface-variant">
                      ₹{p.price} • {p.weight} • Stock {p.stockCount} • {p.aisle}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProductId(p.id);
                        setProdMartId(p.martId);
                        setProdCategoryId(p.categoryId);
                        setProdName(p.name);
                        setProdBrand(p.brand);
                        setProdWeight(p.weight);
                        setProdPrice(String(p.price));
                        setProdMrp(String(p.mrp));
                        setProdBarcode(p.barcode);
                        setProdAisle(p.aisle);
                        setProdStock(String(p.stockCount));
                        setProdMode(p.mode);
                        setProdImage(p.image);
                        setProdIngredients(p.ingredients);
                      }}
                      aria-label={`Edit ${p.name}`}
                      className="rounded-full bg-light-primary text-light-on-primary px-3 py-1 font-label text-label-sm"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProduct(p)}
                      aria-label={`Delete ${p.name}`}
                      className="rounded-full bg-light-error-container text-light-on-error-container px-3 py-1 font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </>
        ) : null}

        {/* MARTS TAB */}
        {isMasterAdmin && tab === 'marts' ? (
          <>
            <form
              onSubmit={handleSaveMart}
              className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
            >
              <h2 className="font-headline text-title-lg text-light-secondary">
                {editingMartId ? 'Edit Mart Template' : 'Add New Mart'}
              </h2>
              <label className="flex flex-col gap-1 text-label-sm">
                <span>Mart Name</span>
                <input
                  type="text"
                  value={martName}
                  onChange={(e) => setMartName(e.target.value)}
                  placeholder="e.g. Organic Village Mart"
                  className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  required
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Mode</span>
                  <select
                    value={martMode}
                    onChange={(e) => {
                      const next = e.target.value as ShoppingMode;
                      setMartMode(next);
                      setMartEtaOrDist(next === 'online' ? '20 min' : '1.4 km');
                    }}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm bg-white"
                  >
                    <option value="instore">In-store</option>
                    <option value="online">Online / Takeaway</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-label-sm">
                  <span>{martMode === 'online' ? 'Delivery ETA' : 'Distance'}</span>
                  <input
                    type="text"
                    value={martEtaOrDist}
                    onChange={(e) => setMartEtaOrDist(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Rating</span>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    max="5"
                    value={martRating}
                    onChange={(e) => setMartRating(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Discount Badge</span>
                  <input
                    type="text"
                    value={martDiscount}
                    onChange={(e) => setMartDiscount(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Highlight</span>
                  <input
                    type="text"
                    value={martHighlight}
                    onChange={(e) => setMartHighlight(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-label-sm">
                <span>Address / Locality</span>
                <input
                  type="text"
                  value={martLocation}
                  onChange={(e) => setMartLocation(e.target.value)}
                  className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5 items-end">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Store Image URL</span>
                  <input
                    type="text"
                    value={martImage}
                    onChange={(e) => setMartImage(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm"
                  />
                </label>
                <label className="rounded-md border border-light-outline-variant px-3 py-2 text-label-sm text-center bg-light-surface-container-low cursor-pointer hover:bg-light-surface-container">
                  <span>Upload Store Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleImageFileUpload(e.target.files?.[0], setMartImage)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { label: 'Fresh Mart', url: IMG.freshMart },
                  { label: 'Daily Mart', url: IMG.dailyMart },
                  { label: 'QuickBasket', url: IMG.quickBasket },
                  { label: 'Super Grocers', url: IMG.superGrocers },
                  { label: 'Bazaar', url: IMG.bazaarExpress },
                  { label: 'Urban Pantry', url: IMG.urbanPantry },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setMartImage(preset.url)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-label border ${
                      martImage === preset.url
                        ? 'bg-light-primary border-success/40 text-light-on-primary font-semibold'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="pt-2 border-t border-light-surface-container">
                <div className="font-label text-label-sm text-light-on-surface-variant uppercase mb-2">
                  Live Reusable MartCard Preview
                </div>
                <div className="max-w-[200px]">
                  <MartCard mart={previewMart} />
                </div>
              </div>

              <button
                type="submit"
                className="rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-5 font-label text-label-lg font-bold"
              >
                {editingMartId ? 'Update Mart' : 'Save Mart'}
              </button>
            </form>

            <section className="flex flex-col gap-2.5">
              <h2 className="font-headline text-title-lg text-light-secondary">
                Marts ({database.marts.length})
              </h2>
              {database.marts.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-title text-title-md text-light-secondary font-semibold truncate">
                      {m.name}
                    </div>
                    <div className="font-body text-body-sm text-light-on-surface-variant">
                      {m.mode} • {m.rating.toFixed(1)}★ • {m.discountBadge} OFF
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMartId(m.id);
                        setMartName(m.name);
                        setMartMode(m.mode === 'both' ? 'instore' : m.mode);
                        setMartLocation(m.locationLabel);
                        setMartRating(String(m.rating));
                        setMartEtaOrDist(m.mode === 'online' ? m.etaLabel : m.distanceKm || '1.5 km');
                        setMartDiscount(m.discountBadge);
                        setMartHighlight(m.highlightText);
                        setMartImage(m.image);
                      }}
                      aria-label={`Edit ${m.name}`}
                      className="rounded-full bg-light-primary text-light-on-primary px-3 py-1 font-label text-label-sm"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMart(m.id)}
                      aria-label={`Delete ${m.name}`}
                      className="rounded-full bg-light-error-container text-light-on-error-container px-3 py-1 font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </>
        ) : null}

        {/* CATEGORIES TAB */}
        {isMasterAdmin && tab === 'categories' ? (
          <>
            <form
              onSubmit={handleSaveCategory}
              className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
            >
              <h2 className="font-headline text-title-lg text-light-secondary">
                {editingCatId ? 'Edit Category' : 'Add New Category'}
              </h2>
              <label className="flex flex-col gap-1 text-label-sm">
                <span>Category Name</span>
                <input
                  type="text"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="e.g. Bakery"
                  className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  required
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Aisle</span>
                  <input
                    type="text"
                    value={catAisle}
                    onChange={(e) => setCatAisle(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>ETA Label</span>
                  <input
                    type="text"
                    value={catEta}
                    onChange={(e) => setCatEta(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Mode</span>
                  <select
                    value={catMode}
                    onChange={(e) => setCatMode(e.target.value as ShoppingMode | 'both')}
                    className="rounded-md border border-light-outline-variant px-2 py-2 text-body-sm bg-white"
                  >
                    <option value="both">Both</option>
                    <option value="instore">In-store</option>
                    <option value="online">Online</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-end">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Category Image URL</span>
                  <input
                    type="text"
                    value={catImage}
                    onChange={(e) => setCatImage(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm"
                  />
                </label>
                <label className="rounded-md border border-light-outline-variant px-3 py-2 text-label-sm text-center bg-light-surface-container-low cursor-pointer hover:bg-light-surface-container">
                  <span>Upload Category Icon</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleImageFileUpload(e.target.files?.[0], setCatImage)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { label: 'Fruits', url: IMG.catFruits },
                  { label: 'Snacks', url: IMG.catSnacks },
                  { label: 'Dairy', url: IMG.catDairy },
                  { label: 'Drinks', url: IMG.catDrinks },
                  { label: 'Care', url: IMG.catCare },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setCatImage(preset.url)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-label border ${
                      catImage === preset.url
                        ? 'bg-light-primary border-success/40 text-light-on-primary font-semibold'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="pt-2 border-t border-light-surface-container">
                <div className="font-label text-label-sm text-light-on-surface-variant uppercase mb-2">
                  Live CategoryTile Preview
                </div>
                <div className="w-20">
                  <CategoryTile category={previewCategory} mode="instore" selected />
                </div>
              </div>

              <button
                type="submit"
                className="rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-5 font-label text-label-lg font-bold"
              >
                {editingCatId ? 'Update Category' : 'Save Category'}
              </button>
            </form>

            <section className="flex flex-col gap-2">
              {database.categories.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-title text-title-md font-semibold">{c.name}</div>
                    <div className="font-body text-body-sm text-light-on-surface-variant">
                      {c.aisle} • {c.etaLabel}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatId(c.id);
                        setCatName(c.name);
                        setCatAisle(c.aisle);
                        setCatEta(c.etaLabel);
                        setCatMode(c.mode);
                        setCatImage(c.image);
                      }}
                      aria-label={`Edit ${c.name}`}
                      className="rounded-full bg-light-primary text-light-on-primary px-3 py-1 font-label text-label-sm"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCategory(c.id)}
                      aria-label={`Delete ${c.name}`}
                      className="rounded-full bg-light-error-container text-light-on-error-container px-3 py-1 font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </>
        ) : null}

        {/* OFFERS TAB */}
        {isMasterAdmin && tab === 'offers' ? (
          <>
            <form
              onSubmit={handleSaveOffer}
              className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
            >
              <h2 className="font-headline text-title-lg text-light-secondary">
                {editingOfferId ? 'Edit Offer Coupon' : 'Add Offer Coupon'}
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Promo Code</span>
                  <input
                    type="text"
                    value={offerCode}
                    onChange={(e) => setOfferCode(e.target.value)}
                    placeholder="e.g. SAVE15"
                    className="rounded-md border border-light-outline-variant px-3 py-2 font-mono text-body-md uppercase"
                    required
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Badge Label</span>
                  <input
                    type="text"
                    value={offerBadge}
                    onChange={(e) => setOfferBadge(e.target.value)}
                    placeholder="15% OFF"
                    className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Title</span>
                  <input
                    type="text"
                    value={offerTitle}
                    onChange={(e) => setOfferTitle(e.target.value)}
                    placeholder="Up to ₹100"
                    className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                    required
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Subtitle</span>
                  <input
                    type="text"
                    value={offerSubtitle}
                    onChange={(e) => setOfferSubtitle(e.target.value)}
                    placeholder="Orders above ₹99"
                    className="rounded-md border border-light-outline-variant px-3 py-2 text-body-md"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Type</span>
                  <select
                    value={offerType}
                    onChange={(e) =>
                      setOfferType(e.target.value as 'percent' | 'flat' | 'free_delivery')
                    }
                    className="rounded-md border border-light-outline-variant px-2 py-2 text-body-sm bg-white"
                  >
                    <option value="percent">Percent %</option>
                    <option value="flat">Flat ₹</option>
                    <option value="free_delivery">Free Del</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Value</span>
                  <input
                    type="number"
                    min="0"
                    value={offerValue}
                    onChange={(e) => setOfferValue(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Min ₹</span>
                  <input
                    type="number"
                    min="0"
                    value={offerMinOrder}
                    onChange={(e) => setOfferMinOrder(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-md"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Category Tab</span>
                  <select
                    value={offerCategory}
                    onChange={(e) => setOfferCategory(e.target.value as OfferCoupon['category'])}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm bg-white"
                  >
                    <option value="Coupons">Coupons</option>
                    <option value="Flash Sales">Flash Sales</option>
                    <option value="Vouchers">Vouchers</option>
                    <option value="Partner Ads">Partner Ads</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-label-sm">
                  <span>Card Theme</span>
                  <select
                    value={offerGradient}
                    onChange={(e) => setOfferGradient(e.target.value)}
                    className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm bg-white"
                  >
                    {OFFER_GRADIENTS.map((g) => (
                      <option key={g.label} value={g.value}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="pt-2 border-t border-light-surface-container">
                <div className="font-label text-label-sm text-light-on-surface-variant uppercase mb-2">
                  Live CouponCard Preview
                </div>
                <CouponCard coupon={previewOffer} />
              </div>

              <button
                type="submit"
                className="rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-5 font-label text-label-lg font-bold"
              >
                {editingOfferId ? 'Update Offer' : 'Publish Offer'}
              </button>
            </form>

            <section className="flex flex-col gap-2">
              {database.offers.map((o) => (
                <div
                  key={o.id}
                  className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono text-title-md font-bold">{o.code}</div>
                    <div className="font-body text-body-sm text-light-on-surface-variant">
                      {o.title} • {o.subtitle}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOfferId(o.id);
                        setOfferCode(o.code);
                        setOfferTitle(o.title);
                        setOfferSubtitle(o.subtitle);
                        setOfferBadge(o.badgeLabel);
                        setOfferType(o.discountType);
                        setOfferValue(String(o.discountValue));
                        setOfferMinOrder(String(o.minOrderAmount));
                        setOfferGradient(o.gradient);
                        setOfferCategory(o.category);
                      }}
                      aria-label={`Edit ${o.code}`}
                      className="rounded-full bg-light-primary text-light-on-primary px-3 py-1 font-label text-label-sm"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteOffer(o.id)}
                      aria-label={`Delete ${o.code}`}
                      className="rounded-full bg-light-error-container text-light-on-error-container px-3 py-1 font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </>
        ) : null}

        {/* SYNC QUEUE TAB */}
        {isMasterAdmin && tab === 'sync' ? (
          <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-lg text-light-secondary">
                Database Sync &amp; Local Cache
              </h2>
              <span
                className={`rounded-full px-3 py-1 font-label text-label-sm font-bold ${
                  isOnline
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-discount-gold text-on-discount-gold'
                }`}
              >
                {isOnline ? 'Online' : 'Offline'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-body-sm">
              <div className="rounded-lg bg-light-surface-container-low p-3">
                <div className="text-light-on-surface-variant">Cached Images</div>
                <div className="font-title text-title-lg font-bold tabular-nums">
                  {cachedImageCount}
                </div>
              </div>
              <div className="rounded-lg bg-light-surface-container-low p-3">
                <div className="text-light-on-surface-variant">Pending Mutations</div>
                <div className="font-title text-title-lg font-bold tabular-nums">
                  {syncQueue.length}
                </div>
              </div>
            </div>

            <div className="text-body-sm text-light-on-surface-variant">
              Status: <strong className="text-light-secondary">{syncStatus}</strong> • DB v
              {database.version}
              {lastSyncError ? ` • ${lastSyncError}` : ''}
            </div>

            <label className="flex items-center justify-between rounded-lg border border-light-outline-variant p-3 cursor-pointer">
              <span className="font-label text-label-md text-light-secondary">
                Simulate Offline Mode
              </span>
              <input
                type="checkbox"
                checked={simulatedOffline}
                onChange={(e) => setSimulatedOffline(e.target.checked)}
                className="h-4 w-4 rounded accent-success"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void refreshImageCache()}
                className="rounded-full border border-light-outline-variant py-2.5 px-4 font-label text-label-md font-semibold"
              >
                Cache All Images
              </button>
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => void syncNow()}
                className="rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-4 font-label text-label-md font-bold disabled:opacity-40"
              >
                Sync Now
              </button>
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-light-surface-container">
              <h3 className="font-label text-label-md text-light-secondary">
                Queued Offline Mutations ({syncQueue.length})
              </h3>
              {syncQueue.length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  All changes are synchronized with the main database.
                </p>
              ) : (
                syncQueue.map((mut) => (
                  <div
                    key={mut.mutationId}
                    className="rounded-md bg-light-surface-container-low p-2.5 flex items-center justify-between text-body-sm"
                  >
                    <span className="font-mono font-semibold">{mut.type}</span>
                    <span className="text-light-on-surface-variant">
                      {new Date(mut.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        ) : null}
      </main>
    </MobileShell>
  );
};
