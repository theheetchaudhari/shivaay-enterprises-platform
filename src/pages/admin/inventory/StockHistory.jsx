import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  History,
  Loader2,
  AlertTriangle,
  Search,
  RefreshCw,
  ArrowUpRight,
  SlidersHorizontal,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  Calendar,
  X,
} from 'lucide-react';
import {
  MOVEMENTS_PAGE_SIZE,
  fetchStockMovements,
  fetchAllProductsForFilter,
  getCurrentAdminUser,
} from './inventoryService';

function formatDateTime(isoString) {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function MovementTypeBadge({ type }) {
  if (type === 'stock_in') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1 rounded-full bg-[#DCFCE7] text-[#16A34A] border border-[#BBF7D0] whitespace-nowrap">
        <ArrowUpRight size={13} />
        Stock In
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1 rounded-full bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A] whitespace-nowrap">
      <SlidersHorizontal size={12} />
      Adjustment
    </span>
  );
}

function formatAdminLabel(createdBy, currentUser) {
  if (!createdBy) return 'Admin';
  if (currentUser && createdBy === currentUser.id) {
    return currentUser.email ? `You (${currentUser.email})` : 'You (Admin)';
  }
  return `Admin (${createdBy.slice(0, 8)}…)`;
}

const StockHistory = ({ refreshTrigger = 0 }) => {
  const [movements, setMovements] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [productFilter, setProductFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Debounce product search input for server-side query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load product filter list & current admin once
  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchAllProductsForFilter(), getCurrentAdminUser()])
      .then(([prodData, user]) => {
        if (!cancelled) {
          setProducts(prodData);
          setCurrentUser(user);
        }
      })
      .catch(() => {
        // Non-fatal; main movement fetch handles errors
      });
    return () => {
      cancelled = true;
    };
  }, [refreshTrigger]);

  const matchingProductIds = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.sku && p.sku.toLowerCase().includes(q))
      )
      .map((p) => p.id);
  }, [products, debouncedSearch]);

  const loadMovements = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchStockMovements({
        productId: productFilter,
        movementType: typeFilter,
        dateFrom,
        dateTo,
        searchQuery: debouncedSearch,
        matchingProductIds,
        page,
        pageSize: MOVEMENTS_PAGE_SIZE,
      });
      setMovements(result.rows);
      setTotalCount(result.totalCount);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err.message || 'Failed to load stock movement history.');
    } finally {
      setLoading(false);
    }
  }, [productFilter, typeFilter, dateFrom, dateTo, debouncedSearch, matchingProductIds, page]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const result = await fetchStockMovements({
          productId: productFilter,
          movementType: typeFilter,
          dateFrom,
          dateTo,
          searchQuery: debouncedSearch,
          matchingProductIds,
          page,
          pageSize: MOVEMENTS_PAGE_SIZE,
        });
        if (!cancelled) {
          setMovements(result.rows);
          setTotalCount(result.totalCount);
          setTotalPages(result.totalPages);
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load stock movement history.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [productFilter, typeFilter, dateFrom, dateTo, debouncedSearch, matchingProductIds, page, refreshTrigger]);

  const hasFilters = Boolean(
    productFilter || typeFilter || dateFrom || dateTo || searchInput.trim()
  );

  const handleClearFilters = () => {
    setProductFilter('');
    setTypeFilter('');
    setDateFrom('');
    setDateTo('');
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  };

  const rangeStart = totalCount === 0 ? 0 : (page - 1) * MOVEMENTS_PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * MOVEMENTS_PAGE_SIZE, totalCount);

  return (
    <div id="stock-history-section" className="space-y-4">
      {/* Filter Bar */}
      <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3">
          {/* Search by product name or SKU */}
          <div className="relative lg:col-span-4">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
            />
            <input
              id="history-search-input"
              type="text"
              placeholder="Search by product name or SKU…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] pl-10 pr-4 text-[14px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
            />
          </div>

          {/* Product Filter */}
          <div className="lg:col-span-3">
            <select
              id="history-product-filter"
              value={productFilter}
              onChange={(e) => {
                setProductFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by product"
              className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-3.5 text-[13px] font-medium text-[#111827] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
            >
              <option value="">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku}){p.archived_at ? ' [Archived]' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Movement Type Filter */}
          <div className="lg:col-span-2">
            <select
              id="history-type-filter"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by movement type"
              className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-3.5 text-[13px] font-medium text-[#111827] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
            >
              <option value="">All Types</option>
              <option value="stock_in">Stock In</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </div>

          {/* Date Range */}
          <div className="grid grid-cols-2 gap-2 md:col-span-2 lg:col-span-3">
            <div className="relative">
              <Calendar
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
              />
              <input
                id="history-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                aria-label="From date"
                className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] pl-8 pr-2 text-[12px] text-[#111827] focus:outline-none focus:border-[#0F172A]"
              />
            </div>
            <div className="relative">
              <Calendar
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
              />
              <input
                id="history-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                aria-label="To date"
                className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] pl-8 pr-2 text-[12px] text-[#111827] focus:outline-none focus:border-[#0F172A]"
              />
            </div>
          </div>
        </div>

        {/* Footer row: count + clear + refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#F1F5F9]">
          <p className="text-[12px] text-[#64748B]">
            {loading ? (
              'Loading movement ledger…'
            ) : (
              <>
                Showing <span className="font-semibold text-[#0F172A]">{rangeStart}–{rangeEnd}</span>{' '}
                of <span className="font-semibold text-[#0F172A]">{totalCount.toLocaleString('en-IN')}</span>{' '}
                permanent audit records
              </>
            )}
          </p>

          <div className="flex items-center gap-2">
            {hasFilters && (
              <button
                id="history-clear-filters-btn"
                type="button"
                onClick={handleClearFilters}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-[10px] bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] text-[12px] font-semibold hover:bg-[#FEE2E2] transition-colors"
              >
                <X size={13} />
                Clear
              </button>
            )}
            <button
              id="history-refresh-btn"
              type="button"
              onClick={loadMovements}
              disabled={loading}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-[#F8FAFC] border border-[#E5E7EB] text-[12px] font-semibold text-[#374151] hover:bg-[#F1F5F9] transition-colors disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="bg-white rounded-[16px] border border-[#E5E7EB] shadow-sm flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 size={32} className="animate-spin text-[#0F172A]" />
          <p className="text-[14px] font-medium text-[#64748B]">Loading stock movement history…</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-[16px] border border-[#FECACA] shadow-sm flex flex-col items-center justify-center py-16 px-4 text-center">
          <div className="w-12 h-12 rounded-full bg-[#FEF2F2] flex items-center justify-center mb-3">
            <AlertTriangle size={24} className="text-[#DC2626]" />
          </div>
          <h3 className="text-[16px] font-bold text-[#0F172A] mb-1">Failed to load history</h3>
          <p className="text-[13px] text-[#64748B] max-w-md mb-4">{error}</p>
          <button
            type="button"
            onClick={loadMovements}
            className="min-h-[44px] px-5 py-2.5 rounded-[12px] bg-[#0F172A] text-white text-[14px] font-semibold hover:bg-[#1e293b]"
          >
            Try Again
          </button>
        </div>
      ) : movements.length === 0 ? (
        <div className="bg-white rounded-[16px] border border-[#E5E7EB] shadow-sm flex flex-col items-center justify-center py-16 px-4 text-center">
          <div className="w-14 h-14 rounded-[16px] bg-[#F1F5F9] flex items-center justify-center mb-4">
            <History size={26} className="text-[#94A3B8]" />
          </div>
          <h3 className="text-[16px] font-bold text-[#0F172A] mb-1">No movements found</h3>
          <p className="text-[13px] text-[#64748B] max-w-sm mb-4">
            {hasFilters
              ? 'No movement records match the selected filters.'
              : 'Stock movements will appear here as a permanent audit log whenever stock is added or adjusted.'}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="min-h-[44px] px-5 py-2.5 rounded-[12px] bg-[#F1F5F9] text-[#0F172A] text-[14px] font-semibold hover:bg-[#E2E8F0]"
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block bg-white rounded-[16px] border border-[#E5E7EB] shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table id="stock-history-table" className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E5E7EB]">
                    <th className="px-5 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Product
                    </th>
                    <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Type
                    </th>
                    <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Change
                    </th>
                    <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Before → After
                    </th>
                    <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Reason
                    </th>
                    <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Admin
                    </th>
                    <th className="px-5 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Date &amp; Time
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((m) => {
                    const unit = m.products?.stock_unit || '';
                    const sku = m.products?.sku || '';
                    return (
                      <tr
                        key={m.id}
                        className="hover:bg-[#F8FAFC] transition-colors border-b border-[#F1F5F9] last:border-b-0"
                      >
                        <td className="px-5 py-3.5">
                          <p className="text-[14px] font-semibold text-[#0F172A] max-w-[210px] truncate">
                            {m.product_name_snapshot}
                          </p>
                          {sku && (
                            <span className="inline-block mt-0.5 font-mono text-[11px] font-semibold text-[#475569] bg-[#F1F5F9] px-1.5 py-0.5 rounded-[5px]">
                              {sku}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <MovementTypeBadge type={m.movement_type} />
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span
                            className={`text-[14px] font-bold tabular-nums ${
                              m.quantity_delta > 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {m.quantity_delta > 0
                              ? `+${m.quantity_delta.toLocaleString('en-IN')}`
                              : m.quantity_delta.toLocaleString('en-IN')}
                          </span>
                          {unit && <span className="ml-1 text-[11px] text-[#64748B]">{unit}</span>}
                        </td>
                        <td className="px-4 py-3.5 text-[13px] text-[#334155] tabular-nums whitespace-nowrap">
                          <span className="text-[#64748B]">
                            {m.quantity_before.toLocaleString('en-IN')}
                          </span>
                          <span className="mx-1.5 text-[#94A3B8]">→</span>
                          <span className="font-bold text-[#0F172A]">
                            {m.quantity_after.toLocaleString('en-IN')}
                          </span>
                          {unit && <span className="ml-1 text-[11px] text-[#64748B]">{unit}</span>}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="text-[13px] text-[#475569] max-w-[240px] line-clamp-2">
                            {m.reason}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#475569] whitespace-nowrap">
                            <UserCheck size={13} className="text-[#94A3B8]" />
                            {formatAdminLabel(m.created_by, currentUser)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-[12px] text-[#64748B] whitespace-nowrap">
                          {formatDateTime(m.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile / Tablet Cards */}
          <div className="lg:hidden space-y-3">
            {movements.map((m) => {
              const unit = m.products?.stock_unit || '';
              const sku = m.products?.sku || '';
              return (
                <div
                  key={m.id}
                  className="bg-white border border-[#E5E7EB] rounded-[16px] p-4 shadow-sm space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-bold text-[#0F172A] break-words">
                        {m.product_name_snapshot}
                      </p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {sku && (
                          <span className="font-mono text-[11px] font-semibold text-[#475569] bg-[#F1F5F9] px-1.5 py-0.5 rounded-[5px]">
                            {sku}
                          </span>
                        )}
                        <p className="text-[12px] text-[#64748B]">
                          {formatDateTime(m.created_at)}
                        </p>
                      </div>
                    </div>
                    <MovementTypeBadge type={m.movement_type} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[#F1F5F9]">
                    <div>
                      <p className="text-[11px] text-[#64748B] uppercase font-semibold">Change</p>
                      <p
                        className={`text-[14px] font-bold tabular-nums ${
                          m.quantity_delta > 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}{' '}
                        <span className="text-[11px] font-normal text-[#64748B]">{unit}</span>
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B] uppercase font-semibold">Before</p>
                      <p className="text-[13px] text-[#334155] tabular-nums">
                        {m.quantity_before} {unit}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B] uppercase font-semibold">After</p>
                      <p className="text-[13px] font-bold text-[#0F172A] tabular-nums">
                        {m.quantity_after} {unit}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-[#F1F5F9] space-y-1">
                    <p className="text-[13px] text-[#334155] break-words">{m.reason}</p>
                    <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                      <UserCheck size={12} />
                      {formatAdminLabel(m.created_by, currentUser)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Server-Side Pagination Controls */}
          <div
            id="history-pagination"
            className="bg-white rounded-[16px] border border-[#E5E7EB] px-4 py-3 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3"
          >
            <p className="text-[13px] text-[#475569]">
              Page <span className="font-bold text-[#0F172A]">{page}</span> of{' '}
              <span className="font-bold text-[#0F172A]">{totalPages}</span>
            </p>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                id="history-prev-page-btn"
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[12px] text-[13px] font-semibold bg-[#F8FAFC] border border-[#E5E7EB] text-[#0F172A] hover:bg-[#F1F5F9] transition-colors disabled:opacity-40"
              >
                <ChevronLeft size={16} />
                Previous
              </button>
              <button
                id="history-next-page-btn"
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[12px] text-[13px] font-semibold bg-[#0F172A] text-white hover:bg-[#1e293b] transition-colors disabled:opacity-40"
              >
                Next
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default StockHistory;
