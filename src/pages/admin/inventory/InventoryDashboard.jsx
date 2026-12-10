import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Boxes,
  Package,
  IndianRupee,
  TrendingUp,
  Wallet,
  Plus,
  SlidersHorizontal,
  Search,
  History,
  CheckCircle2,
  X,
  RefreshCw,
  Info,
  AlertTriangle,
} from 'lucide-react';
import AdminLayout from '../../../layouts/AdminLayout';
import {
  fetchInventoryItems,
  calculateInventorySummary,
  formatINR,
} from './inventoryService';
import InventoryTable from './InventoryTable';
import StockInModal from './StockInModal';
import StockAdjustmentModal from './StockAdjustmentModal';
import LowStockSettings from './LowStockSettings';
import ProductInventoryDetailModal from './ProductInventoryDetailModal';
import StockHistory from './StockHistory';
import CustomSelect from './CustomSelect';

const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.3, delay: i * 0.06, ease: 'easeOut' },
  }),
};

function SummaryCard({
  id,
  label,
  value,
  note,
  badge,
  icon: Icon,
  iconBg,
  iconColor,
  valueColor = 'text-[#0F172A]',
  index,
}) {
  return (
    <motion.div
      id={id}
      variants={fadeUp}
      custom={index}
      initial="hidden"
      animate="visible"
      className="bg-white rounded-[14px] sm:rounded-[16px] border border-[#E5E7EB] p-3 sm:p-5 shadow-sm hover:shadow-md transition-shadow duration-200 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3"
    >
      <div className="min-w-0 flex-1 flex flex-col justify-between">
        <div className="flex items-start justify-between gap-1.5 mb-1">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <p className="text-[11px] sm:text-[13px] font-semibold sm:font-medium text-[#6B7280] leading-tight">
              {label}
            </p>
            {badge && (
              <span className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wide px-1.5 sm:px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#475569]">
                {badge}
              </span>
            )}
          </div>
          <div className={`sm:hidden w-7 h-7 rounded-[8px] ${iconBg} flex items-center justify-center shrink-0`}>
            <Icon size={14} className={iconColor} />
          </div>
        </div>
        <p className={`text-[18px] sm:text-[26px] font-bold leading-tight tabular-nums break-words ${valueColor}`}>
          {value}
        </p>
        <p className="text-[11px] sm:text-[12px] text-[#64748B] mt-1 sm:mt-1.5 leading-snug line-clamp-2">
          {note}
        </p>
      </div>
      <div className={`hidden sm:flex w-11 h-11 rounded-[12px] ${iconBg} items-center justify-center shrink-0`}>
        <Icon size={21} className={iconColor} />
      </div>
    </motion.div>
  );
}

const InventoryDashboard = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'history'
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'in_stock' | 'low_stock' | 'out_of_stock'

  // Modal states
  const [stockInTarget, setStockInTarget] = useState(null); // null | { product }
  const [adjustTarget, setAdjustTarget] = useState(null); // null | { product }
  const [thresholdProduct, setThresholdProduct] = useState(null);
  const [detailProduct, setDetailProduct] = useState(null);

  // Toast / banner notification
  const [successMessage, setSuccessMessage] = useState(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchInventoryItems();
      setItems(data);
    } catch (err) {
      setError(err.message || 'Failed to load inventory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchInventoryItems();
        if (!cancelled) {
          setItems(data);
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load inventory.');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOperationSuccess = (message) => {
    setSuccessMessage(message);
    loadInventory();
    setHistoryRefreshKey((k) => k + 1);
  };

  useEffect(() => {
    if (!successMessage) return undefined;
    const timer = setTimeout(() => setSuccessMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [successMessage]);

  const metrics = useMemo(() => calculateInventorySummary(items), [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === 'all' || item.stockStatus.key === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [items, searchQuery, statusFilter]);

  const hasFilters = Boolean(searchQuery.trim() || statusFilter !== 'all');

  const statusChips = [
    {
      key: 'all',
      label: 'All',
      count: metrics.totalProducts,
      activeClass: 'bg-[#0F172A] text-white border-[#0F172A]',
      idleClass: 'bg-white text-[#374151] border-[#E5E7EB] hover:bg-[#F8FAFC]',
    },
    {
      key: 'in_stock',
      label: 'In Stock',
      count: metrics.inStockCount,
      activeClass: 'bg-[#16A34A] text-white border-[#16A34A]',
      idleClass: 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0] hover:bg-[#DCFCE7]',
    },
    {
      key: 'low_stock',
      label: 'Low Stock',
      count: metrics.lowStockCount,
      activeClass: 'bg-[#D97706] text-white border-[#D97706]',
      idleClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] hover:bg-[#FEF3C7]',
    },
    {
      key: 'out_of_stock',
      label: 'Out of Stock',
      count: metrics.outOfStockCount,
      activeClass: 'bg-[#DC2626] text-white border-[#DC2626]',
      idleClass: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] hover:bg-[#FEE2E2]',
    },
  ];

  const purchaseCardValue = loading
    ? '…'
    : error
    ? '—'
    : metrics.totalProducts === 0
    ? formatINR(0)
    : metrics.stockPurchaseValue !== null
    ? formatINR(metrics.stockPurchaseValue)
    : 'Not configured';

  const purchaseCardNote = loading
    ? 'Calculating current-cost stock value…'
    : error
    ? 'Unable to load inventory valuation'
    : metrics.missingPurchasePriceCount > 0
    ? `Current cost basis • ${metrics.missingPurchasePriceCount} product(s) missing purchase price`
    : 'Current purchase price × stock on hand';

  const salesCardValue = loading
    ? '…'
    : error
    ? '—'
    : metrics.totalProducts === 0
    ? formatINR(0)
    : metrics.potentialSalesValue !== null
    ? formatINR(metrics.potentialSalesValue)
    : 'Not configured';

  const salesCardNote = loading
    ? 'Calculating potential revenue…'
    : error
    ? 'Unable to load sales valuation'
    : metrics.missingSellingPriceCount > 0
    ? `${metrics.missingSellingPriceCount} product(s) missing selling price`
    : 'Selling price × stock on hand';

  const marginCardValue = loading
    ? '…'
    : error
    ? '—'
    : metrics.totalProducts === 0
    ? formatINR(0)
    : metrics.potentialGrossMargin !== null
    ? formatINR(metrics.potentialGrossMargin)
    : 'Incomplete pricing';

  const marginCardNote = loading
    ? 'Calculating estimated margin…'
    : error
    ? 'Unable to load margin estimate'
    : metrics.incompletePricingCount > 0
    ? `Estimate before expenses & taxes • Excludes ${metrics.incompletePricingCount} unpriced item(s)`
    : 'Estimate before expenses & taxes';

  const marginValueColor =
    !loading && metrics.potentialGrossMargin !== null
      ? metrics.potentialGrossMargin >= 0
        ? 'text-[#16A34A]'
        : 'text-[#DC2626]'
      : 'text-[#0F172A]';

  return (
    <AdminLayout pageTitle="Inventory">
      {/* Page Header */}
      <motion.div
        id="admin-inventory-header"
        variants={fadeUp}
        initial="hidden"
        animate="visible"
        custom={0}
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 mb-4 sm:mb-6"
      >
        <div>
          <p className="text-[11px] sm:text-[13px] font-semibold uppercase tracking-widest text-[#6B7280] mb-0.5 sm:mb-1">
            Warehouse &amp; Valuation
          </p>
          <h2 className="text-[20px] sm:text-[26px] font-heading font-bold text-[#0F172A] leading-tight">
            Inventory Management
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            id="inventory-add-stock-global-btn"
            type="button"
            disabled={loading || items.length === 0}
            title={
              !loading && !error && items.length === 0
                ? 'No active products available for inventory'
                : undefined
            }
            onClick={() => setStockInTarget({ product: items[0] || null })}
            className="min-h-[40px] sm:min-h-[44px] inline-flex items-center justify-center gap-1.5 sm:gap-2 bg-[#0F172A] text-white px-3 sm:px-4 py-2 sm:py-2.5 rounded-[12px] text-[13px] sm:text-[14px] font-semibold hover:bg-[#1e293b] active:scale-[0.98] transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus size={15} />
            Add Stock
          </button>
          <button
            id="inventory-adjust-stock-global-btn"
            type="button"
            disabled={loading || items.length === 0}
            title={
              !loading && !error && items.length === 0
                ? 'No active products available for inventory'
                : undefined
            }
            onClick={() => setAdjustTarget({ product: items[0] || null })}
            className="min-h-[40px] sm:min-h-[44px] inline-flex items-center justify-center gap-1.5 sm:gap-2 bg-white text-[#0F172A] border border-[#E5E7EB] px-3 sm:px-4 py-2 sm:py-2.5 rounded-[12px] text-[13px] sm:text-[14px] font-semibold hover:bg-[#F8FAFC] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <SlidersHorizontal size={14} />
            Adjust Stock
          </button>
        </div>
      </motion.div>

      {/* Success Toast Banner */}
      <AnimatePresence>
        {successMessage && (
          <motion.div
            id="inventory-success-banner"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="mb-5 flex items-center justify-between gap-3 bg-[#F0FDF4] border border-[#86EFAC] rounded-[14px] px-4 py-3 shadow-2xs"
          >
            <div className="flex items-center gap-2.5">
              <CheckCircle2 size={18} className="text-[#16A34A] shrink-0" />
              <p className="text-[13px] font-semibold text-[#166534]">{successMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="p-1.5 rounded-lg text-[#166534] hover:bg-[#DCFCE7] transition-colors"
              aria-label="Dismiss notification"
            >
              <X size={16} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Summary KPIs (2x2 on mobile, 4-col on xl) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4 mb-3 sm:mb-4">
        <SummaryCard
          id="inv-kpi-total-products"
          label="Total Products"
          value={loading ? '…' : error ? '—' : metrics.totalProducts.toLocaleString('en-IN')}
          note={
            loading
              ? 'Loading tracked SKUs…'
              : error
              ? 'Inventory data failed to load'
              : `${metrics.lowStockCount} low stock • ${metrics.outOfStockCount} out of stock`
          }
          icon={Package}
          iconBg="bg-[#EFF6FF]"
          iconColor="text-[#2563EB]"
          index={1}
        />
        <SummaryCard
          id="inv-kpi-purchase-value"
          label="Stock Purchase Value"
          value={purchaseCardValue}
          note={purchaseCardNote}
          icon={Wallet}
          iconBg="bg-[#F1F5F9]"
          iconColor="text-[#0F172A]"
          index={2}
        />
        <SummaryCard
          id="inv-kpi-sales-value"
          label="Potential Sales Value"
          value={salesCardValue}
          note={salesCardNote}
          icon={IndianRupee}
          iconBg="bg-[#F0FDF4]"
          iconColor="text-[#16A34A]"
          index={3}
        />
        <SummaryCard
          id="inv-kpi-gross-margin"
          label="Potential Gross Margin"
          badge="Estimate"
          value={marginCardValue}
          note={marginCardNote}
          valueColor={marginValueColor}
          icon={TrendingUp}
          iconBg="bg-[#FFFBEB]"
          iconColor="text-[#D97706]"
          index={4}
        />
      </div>

      {/* Transparent Valuation & Pricing Notice */}
      {!loading && items.length > 0 && (
        <div
          id="inventory-valuation-note"
          className={`mb-4 sm:mb-6 flex items-start gap-2 sm:gap-2.5 rounded-[12px] sm:rounded-[14px] border px-3 sm:px-4 py-2 sm:py-3 text-[11px] sm:text-[12px] leading-snug sm:leading-relaxed ${
            metrics.incompletePricingCount > 0
              ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
              : 'bg-[#F8FAFC] border-[#E5E7EB] text-[#475569]'
          }`}
        >
          {metrics.incompletePricingCount > 0 ? (
            <AlertTriangle size={15} className="text-[#D97706] shrink-0 mt-0.5" />
          ) : (
            <Info size={15} className="text-[#64748B] shrink-0 mt-0.5" />
          )}
          <div>
            <span className="font-semibold">Valuation method:</span> Calculated from current product
            purchase &amp; selling prices per stock unit (not FIFO or weighted-average costing). Gross
            margin is an estimate before expenses and taxes.
            {metrics.incompletePricingCount > 0 && (
              <span className="font-semibold">
                {' '}
                {metrics.incompletePricingCount} product(s) have incomplete pricing and are excluded
                from margin totals rather than treated as ₹0.
              </span>
            )}
          </div>
        </div>
      )}

      {/* Tabs (segmented pill bar on mobile, underline tabs on sm+) */}
      <div className="grid grid-cols-2 gap-1 bg-[#E2E8F0]/70 p-1 rounded-[12px] mb-3.5 sm:flex sm:items-center sm:gap-2 sm:bg-transparent sm:p-0 sm:rounded-none sm:mb-5 sm:border-b sm:border-[#E5E7EB]">
        <button
          id="inv-tab-overview"
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`min-h-[38px] sm:min-h-[44px] inline-flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 text-[13px] sm:text-[14px] font-semibold rounded-[9px] sm:rounded-none sm:border-b-2 transition-all ${
            activeTab === 'overview'
              ? 'bg-white text-[#0F172A] shadow-2xs sm:bg-transparent sm:shadow-none sm:border-[#DC2626]'
              : 'text-[#64748B] hover:text-[#0F172A] sm:border-transparent'
          }`}
        >
          <Boxes size={15} />
          Stock Balances
        </button>
        <button
          id="inv-tab-history"
          type="button"
          onClick={() => setActiveTab('history')}
          className={`min-h-[38px] sm:min-h-[44px] inline-flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 text-[13px] sm:text-[14px] font-semibold rounded-[9px] sm:rounded-none sm:border-b-2 transition-all ${
            activeTab === 'history'
              ? 'bg-white text-[#0F172A] shadow-2xs sm:bg-transparent sm:shadow-none sm:border-[#DC2626]'
              : 'text-[#64748B] hover:text-[#0F172A] sm:border-transparent'
          }`}
        >
          <History size={15} />
          Movement History
        </button>
      </div>

      {activeTab === 'overview' ? (
        <div className="space-y-3 sm:space-y-4">
          {/* Search, Status Pills & Dropdown Filter */}
          <div className="bg-white rounded-[14px] sm:rounded-[16px] border border-[#E5E7EB] p-3 sm:p-4 shadow-sm space-y-2.5 sm:space-y-3">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="relative flex-1 min-w-0">
                <Search
                  size={15}
                  className="absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
                />
                <input
                  id="inventory-search-input"
                  type="text"
                  placeholder="Search name or SKU…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-10 sm:h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[11px] sm:rounded-[12px] pl-9 sm:pl-10 pr-3 sm:pr-4 text-[13px] sm:text-[14px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
                />
              </div>

              <div className="hidden sm:block">
                <CustomSelect
                  id="inventory-status-filter"
                  value={statusFilter}
                  onChange={(val) => setStatusFilter(val)}
                  ariaLabel="Filter by stock status"
                  className="w-[190px]"
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'in_stock', label: 'In Stock' },
                    { value: 'low_stock', label: 'Low Stock' },
                    { value: 'out_of_stock', label: 'Out of Stock' },
                  ]}
                />
              </div>

              <button
                id="inventory-refresh-btn"
                type="button"
                onClick={loadInventory}
                disabled={loading}
                aria-label="Refresh inventory"
                className="h-10 sm:h-11 w-10 sm:w-auto inline-flex items-center justify-center gap-1.5 sm:px-4 rounded-[11px] sm:rounded-[12px] bg-[#F8FAFC] border border-[#E5E7EB] text-[13px] font-semibold text-[#374151] hover:bg-[#F1F5F9] transition-colors disabled:opacity-50 shrink-0"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>

            {/* Compact Status Filter Chips (single scrollable row on mobile) */}
            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto sm:flex-wrap pt-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {statusChips.map((chip) => {
                const isActive = statusFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    id={`inventory-status-chip-${chip.key}`}
                    type="button"
                    onClick={() => setStatusFilter(chip.key)}
                    className={`shrink-0 min-h-[32px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full border text-[11px] sm:text-[12px] font-semibold transition-colors whitespace-nowrap ${
                      isActive ? chip.activeClass : chip.idleClass
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] sm:text-[11px] tabular-nums ${
                        isActive ? 'bg-white/20 text-white' : 'bg-black/5'
                      }`}
                    >
                      {loading ? '…' : chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <InventoryTable
            items={filteredItems}
            totalActiveProducts={items.length}
            loading={loading}
            error={error}
            hasFilters={hasFilters}
            onRetry={loadInventory}
            onClearFilters={() => {
              setSearchQuery('');
              setStatusFilter('all');
            }}
            onStockIn={(product) => setStockInTarget({ product })}
            onAdjust={(product) => setAdjustTarget({ product })}
            onEditThreshold={(product) => setThresholdProduct(product)}
            onViewDetail={(product) => setDetailProduct(product)}
          />
        </div>
      ) : (
        <StockHistory refreshTrigger={historyRefreshKey} />
      )}

      {/* Modals & Bottom Sheets */}
      {detailProduct && (
        <ProductInventoryDetailModal
          product={detailProduct}
          onClose={() => setDetailProduct(null)}
          onStockIn={(product) => setStockInTarget({ product })}
          onAdjust={(product) => setAdjustTarget({ product })}
          onEditThreshold={(product) => setThresholdProduct(product)}
        />
      )}

      {stockInTarget && (
        <StockInModal
          open={Boolean(stockInTarget)}
          products={items}
          initialProduct={stockInTarget.product}
          onClose={() => setStockInTarget(null)}
          onSuccess={handleOperationSuccess}
        />
      )}

      {adjustTarget && (
        <StockAdjustmentModal
          open={Boolean(adjustTarget)}
          products={items}
          initialProduct={adjustTarget.product}
          onClose={() => setAdjustTarget(null)}
          onSuccess={handleOperationSuccess}
        />
      )}

      {thresholdProduct && (
        <LowStockSettings
          product={thresholdProduct}
          onClose={() => setThresholdProduct(null)}
          onSuccess={handleOperationSuccess}
        />
      )}
    </AdminLayout>
  );
};

export default InventoryDashboard;
