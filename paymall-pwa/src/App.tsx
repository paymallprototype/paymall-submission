import React from 'react';
import { PayMallProvider, usePayMall } from './context/PayMallContext';
import { AccountsPage } from './pages/AccountsPage';
import { AdminPage } from './pages/AdminPage';
import { CartPage } from './pages/CartPage';
import { HomePage } from './pages/HomePage';
import { MartPage } from './pages/MartPage';
import { OffersPage } from './pages/OffersPage';
import { OrderDetailsPage } from './pages/OrderDetailsPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProductPage } from './pages/ProductPage';
import { ScanPage } from './pages/ScanPage';
import { SplashPage } from './pages/SplashPage';
import { CartSwitchModal } from './components/templates/CartSwitchModal';
import { ChooseMartModal } from './components/templates/ChooseMartModal';

const PayMallRouter: React.FC = () => {
  const { route, canAccessAdmin, isVerifyingAdminAccess } = usePayMall();

  switch (route) {
    case 'splash':
      return <SplashPage />;
    case 'home':
      return <HomePage />;
    case 'mart':
      return <MartPage />;
    case 'product':
      return <ProductPage />;
    case 'scan':
      return <ScanPage />;
    case 'offers':
      return <OffersPage />;
    case 'cart':
      return <CartPage />;
    case 'orders':
      return <OrdersPage />;
    case 'order-details':
      return <OrderDetailsPage />;
    case 'accounts':
      return <AccountsPage />;
    case 'admin':
      return <AdminPage />;
    default:
      return <HomePage />;
  }
};

export default function App() {
  return (
    <PayMallProvider>
      <PayMallRouter />
      <CartSwitchModal />
      <ChooseMartModal />
    </PayMallProvider>
  );
}
