import React, { Suspense, lazy, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { StoreProvider, useStore } from './context/StoreContext';
import { Navbar } from './components/Navbar';
import { HomeHero } from './components/HomeHero';
import { FeaturesSection } from './components/FeaturesSection';
import { LatestProducts } from './components/LatestProducts';
import { DirectOrderBanner } from './components/DirectOrderBanner';
import {
  CategoriesShowcaseSection,
  FeaturedProductsSection,
  BestSellingSection,
  UcHighlightBanner,
} from './components/HomepageSections';
const ProductsPage = lazy(() => import('./components/ProductsPage').then((module) => ({ default: module.ProductsPage })));
const ProductDetailsPage = lazy(() => import('./components/ProductDetailsPage').then((module) => ({ default: module.ProductDetailsPage })));
const PubgAccountsPage = lazy(() => import('./components/PubgAccountsPage').then((module) => ({ default: module.PubgAccountsPage })));
const PubgUcPage = lazy(() => import('./components/PubgUcPage').then((module) => ({ default: module.PubgUcPage })));
const DeliveryRatesPage = lazy(() => import('./components/DeliveryRatesPage').then((module) => ({ default: module.DeliveryRatesPage })));
const ContactPage = lazy(() => import('./components/ContactPage').then((module) => ({ default: module.ContactPage })));
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));
import { AdminLogin } from './components/AdminLogin';
const CartDrawer = lazy(() => import('./components/CartDrawer').then((module) => ({ default: module.CartDrawer })));
const CheckoutModal = lazy(() => import('./components/CheckoutModal').then((module) => ({ default: module.CheckoutModal })));
const PubgUcModal = lazy(() => import('./components/PubgUcModal').then((module) => ({ default: module.PubgUcModal })));
const PubgAccountModal = lazy(() => import('./components/PubgAccountModal').then((module) => ({ default: module.PubgAccountModal })));
const SellAccountModal = lazy(() => import('./components/SellAccountModal').then((module) => ({ default: module.SellAccountModal })));
const VideoPreviewModal = lazy(() => import('./components/VideoPreviewModal').then((module) => ({ default: module.VideoPreviewModal })));
import { SplashScreen } from './components/SplashScreen';
import { Footer } from './components/Footer';
import { DEFAULT_HOMEPAGE_CONFIG } from './data/initialData';
import { HomepageSectionKey } from './types';
import { getAdminToken } from './utils/adminAuth';

const AppContent: React.FC = () => {
  const [showSplash, setShowSplash] = useState(true);
  const {
    currentPage,
    setCurrentPage,
    shouldRestoreProductScroll,
    settings,
    isCartOpen,
    isCheckoutOpen,
    selectedUcPackage,
    selectedAccountForBuy,
    isSellAccountOpen,
    previewVideoUrl,
    isAdminAuthenticated,
    logoutAdmin,
    refreshAdminAuthStatus,
  } = useStore();

  // Support direct URL access via #admin or ?page=admin
  useEffect(() => {
    const handleUrlCheck = () => {
      const hash = window.location.hash;
      const search = window.location.search;
      if (hash === '#admin' || hash === '#/admin' || search.includes('page=admin') || search.includes('admin=true')) {
        setCurrentPage('admin');
      }
    };

    handleUrlCheck();
    window.addEventListener('hashchange', handleUrlCheck);
    return () => window.removeEventListener('hashchange', handleUrlCheck);
  }, [setCurrentPage]);

  // Verify active Bearer token with server when entering admin page
  useEffect(() => {
    if (currentPage === 'admin') {
      refreshAdminAuthStatus();
      const token = getAdminToken();
      if (token && !token.startsWith('gas_session_')) {
        fetch('/api/admin/auth/verify', {
          headers: { Authorization: `Bearer ${token}` },
        })
          .then((res) => {
            if (res.status === 401) {
              logoutAdmin();
            }
          })
          .catch(() => {});
      }
    }
  }, [currentPage]);

  // Scroll to top smoothly on page change
  useEffect(() => {
    if (currentPage === 'products' && shouldRestoreProductScroll) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentPage]);

  const homepage = settings.homepage || DEFAULT_HOMEPAGE_CONFIG;
  const sectionOrder: HomepageSectionKey[] =
    Array.isArray(homepage.sectionOrder) && homepage.sectionOrder.length > 0
      ? homepage.sectionOrder
      : DEFAULT_HOMEPAGE_CONFIG.sectionOrder;

  const renderHomepageSection = (key: HomepageSectionKey) => {
    switch (key) {
      case 'hero':
        return <HomeHero key="hero" />;
      case 'features':
        return homepage.showFeaturesSection ? <FeaturesSection key="features" /> : null;
      case 'categories':
        return homepage.showCategoriesShowcase ? <CategoriesShowcaseSection key="categories" /> : null;
      case 'featured':
        return homepage.showFeaturedSection ? <FeaturedProductsSection key="featured" /> : null;
      case 'latest':
        return homepage.showLatestSection ? <LatestProducts key="latest" /> : null;
      case 'best_selling':
        return homepage.showBestSellingSection ? <BestSellingSection key="best_selling" /> : null;
      case 'uc_banner':
        return homepage.showUcDeliverySection ? <UcHighlightBanner key="uc_banner" /> : null;
      case 'direct_order':
        return <DirectOrderBanner key="direct_order" />;
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0c10] bg-gaming-tactical text-[#e0e2ec] flex flex-col font-['Cairo',sans-serif] selection:bg-red-600 selection:text-white">
      {/* Navbar */}
      <Navbar />

      {/* Main Content Pages with Smooth Motion Transition */}
      <main className="flex-1">
        <Suspense fallback={<div className="min-h-[50vh]" aria-hidden="true" />}>
          <AnimatePresence mode="wait">
            <motion.div
              key={currentPage}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              className="w-full"
            >
            {currentPage === 'home' && (
              <>
                {sectionOrder.map((secKey) => renderHomepageSection(secKey))}
              </>
            )}

            {currentPage === 'products' && <ProductsPage />}
            {currentPage === 'product_detail' && <ProductDetailsPage />}
            {currentPage === 'pubg_accounts' && <PubgAccountsPage />}
            {currentPage === 'pubg_uc' && <PubgUcPage />}
            {currentPage === 'delivery_rates' && <DeliveryRatesPage />}
            {currentPage === 'contact' && <ContactPage />}
            {currentPage === 'admin' && (
              isAdminAuthenticated ? (
                <AdminDashboard />
              ) : (
                <AdminLogin
                  onLoginSuccess={() => {}}
                  onCancel={() => setCurrentPage('home')}
                />
              )
            )}
            </motion.div>
          </AnimatePresence>
        </Suspense>
      </main>

      {/* Footer */}
      <Footer />

      {/* Global Drawers & Modals */}
      <Suspense fallback={null}>
        {isCartOpen && <CartDrawer />}
        {isCheckoutOpen && <CheckoutModal />}
        {selectedUcPackage && <PubgUcModal />}
        {selectedAccountForBuy && <PubgAccountModal />}
        {isSellAccountOpen && <SellAccountModal />}
        {previewVideoUrl && <VideoPreviewModal />}
      </Suspense>
      {showSplash && <SplashScreen duration={5000} onComplete={() => setShowSplash(false)} />}
    </div>
  );
};

export default function App() {
  return (
    <StoreProvider>
      <AppContent />
    </StoreProvider>
  );
}
