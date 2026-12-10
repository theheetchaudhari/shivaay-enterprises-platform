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
      className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm hover:shadow-md transition-shadow duration-200 flex items-start justify-between gap-3"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap mb-1">
          <p className="text-[13px] font-medium text-[#6B7280]">{label}</p>
          {badge && (
            <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#475569]">
              {badge}
            </span>
          )}
        </div>
        <p className={`text-[22px] sm:text-[26px] font-bold leading-tight tabular-nums break-words ${valueColor}`}>
          {value}
        </p>
        <p className="text-[12px] text-[#64748B] mt-1.5 leading-snug">{note}</p>
      </div>
      <div className={`w-11 h-11 rounded-[12px] ${iconBg} flex items-center justify-center shrink-0`}>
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
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6"
      >
        <div>
          <p className="text-[13px] font-semibold uppercase tracking-widest text-[#6B7280] mb-1">
            Warehouse &amp; Valuation
          </p>
          <h2 className="text-[22px] sm:text-[26px] font-heading font-bold text-[#0F172A] leading-tight">
            Inventory Management
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5">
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
            className="min-h-[44px] inline-flex items-center justify-center gap-2 bg-[#0F172A] text-white px-4 py-2.5 rounded-[12px] text-[14px] font-semibold hover:bg-[#1e293b] transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus size={16} />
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
            className="min-h-[44px] inline-flex items-center justify-center gap-2 bg-white text-[#0F172A] border border-[#E5E7EB] px-4 py-2.5 rounded-[12px] text-[14px] font-semibold hover:bg-[#F8FAFC] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <SlidersHorizontal size={15} />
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

      {/* Summary KPIs (4 cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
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
          className={`mb-6 flex items-start gap-2.5 rounded-[14px] border px-4 py-3 text-[12px] leading-relaxed ${
            metrics.incompletePricingCount > 0
              ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
              : 'bg-[#F8FAFC] border-[#E5E7EB] text-[#475569]'
          }`}
        >
          {metrics.incompletePricingCount > 0 ? (
            <AlertTriangle size={16} className="text-[#D97706] shrink-0 mt-0.5" />
          ) : (
            <Info size={16} className="text-[#64748B] shrink-0 mt-0.5" />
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

      {/* Tabs */}
      <div className="flex items-center gap-2 mb-5 border-b border-[#E5E7EB]">
        <button
          id="inv-tab-overview"
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-[14px] font-semibold border-b-2 transition-colors ${
            activeTab === 'overview'
              ? 'border-[#DC2626] text-[#0F172A]'
              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          <Boxes size={16} />
          Stock Balances
        </button>
        <button
          id="inv-tab-history"
          type="button"
          onClick={() => setActiveTab('history')}
          className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-[14px] font-semibold border-b-2 transition-colors ${
            activeTab === 'history'
              ? 'border-[#DC2626] text-[#0F172A]'
              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          <History size={16} />
          Movement History
        </button>
      </div>

      {activeTab === 'overview' ? (
        <div className="space-y-4">
          {/* Search, Status Pills & Dropdown Filter */}
          <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
              <div className="relative flex-1">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
                />
                <input
                  id="inventory-search-input"
                  type="text"
                  placeholder="Search by product name or SKU (e.g. SHV-0001)…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] pl-10 pr-4 text-[14px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
                />
              </div>

              <div className="flex items-center gap-2.5">
                <CustomSelect
                  id="inventory-status-filter"
                  value={statusFilter}
                  onChange={(val) => setStatusFilter(val)}
                  ariaLabel="Filter by stock status"
                  className="flex-1 sm:w-[190px]"
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'in_stock', label: 'In Stock' },
                    { value: 'low_stock', label: 'Low Stock' },
                    { value: 'out_of_stock', label: 'Out of Stock' },
                  ]}
                />

                <button
                  id="inventory-refresh-btn"
                  type="button"
                  onClick={loadInventory}
                  disabled={loading}
                  className="h-11 inline-flex items-center justify-center gap-1.5 px-4 rounded-[12px] bg-[#F8FAFC] border border-[#E5E7EB] text-[13px] font-semibold text-[#374151] hover:bg-[#F1F5F9] transition-colors disabled:opacity-50 shrink-0"
                >
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
              </div>
            </div>

            {/* Compact Status Filter Chips */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {statusChips.map((chip) => {
                const isActive = statusFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    id={`inventory-status-chip-${chip.key}`}
                    type="button"
                    onClick={() => setStatusFilter(chip.key)}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[12px] font-semibold transition-colors ${
                      isActive ? chip.activeClass : chip.idleClass
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[11px] tabular-nums ${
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
