import React, { useState, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { Order } from '../types';
import {
  ClipboardList,
  Search,
  RefreshCw,
  Phone,
  MessageCircle,
  Truck,
  Package,
  Zap,
  Gamepad2,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Shield,
} from 'lucide-react';

interface AdminOrdersTabProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

const STATUS_META: Record<
  Order['status'],
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'قيد الانتظار',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  processing: {
    label: 'جاري التجهيز',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  completed: {
    label: 'مكتمل',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  cancelled: {
    label: 'ملغي',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
};

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({ showToast }) => {
  const { orders, fetchOrdersFromSheets, updateOrderStatus } = useStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | Order['type']>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | Order['status']>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const pending = orders.filter((o) => o.status === 'pending').length;
    const processing = orders.filter((o) => o.status === 'processing').length;
    const completed = orders.filter((o) => o.status === 'completed').length;
    const totalValue = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((acc, o) => acc + (Number(o.total) || 0), 0);
    return { total: orders.length, pending, processing, completed, totalValue };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (typeFilter !== 'all' && o.type !== typeFilter) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        o.id,
        o.customerName,
        o.phone,
        o.altPhone,
        o.city,
        o.region,
        o.pubgId,
        o.packageName,
        o.notes,
        ...(o.items || []).map((i) => i.productName),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [orders, searchQuery, typeFilter, statusFilter]);

  const handleRefreshOrders = async () => {
    setIsRefreshing(true);
    try {
      const list = await fetchOrdersFromSheets();
      showToast(
        'success',
        `تم تحديث قائمة الطلبات الموحدة بنجاح (${list.length} طلب محفوظ).`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر تحديث الطلبات من Google Sheets');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleStatusChange = async (order: Order, nextStatus: Order['status']) => {
    if (order.status === nextStatus) return;
    setUpdatingOrderId(order.id);
    try {
      await updateOrderStatus(order.id, nextStatus);
      showToast(
        'success',
        `تم تحديث حالة الطلب #${order.id} إلى "${STATUS_META[nextStatus].label}"`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر تحديث حالة الطلب');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const formatPhoneWa = (phone: string) => {
    const digits = (phone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.startsWith('218') ? digits : `218${digits.replace(/^0+/, '')}`;
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header & Refresh */}
      <div className="bg-[#12141e] border border-white/10 rounded-3xl p-5 sm:p-6 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-red-500" />
              <span>إدارة الطلبات الواردة الموحدة</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              عرض موحد وآمن لكافة طلبات المعدات والشدات والحسابات المسجلة (سجل الطلبات التاريخي محفوظ ولا يتم حذف أي طلب عميل).
            </p>
          </div>

          <button
            type="button"
            onClick={handleRefreshOrders}
            disabled={isRefreshing}
            className="px-4 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-red-950/40 disabled:opacity-50 cursor-pointer transition-all"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'جارٍ التحديث من الشيت...' : 'تحديث الطلبات من Google Sheets'}</span>
          </button>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-[#151824] border border-white/10 rounded-2xl p-3.5">
            <span className="text-[11px] text-slate-400 block">إجمالي الطلبات</span>
            <span className="text-xl font-black text-white font-mono tabular-nums mt-1 block">
              {stats.total}
            </span>
          </div>
          <div className="bg-[#151824] border border-amber-500/20 rounded-2xl p-3.5">
            <span className="text-[11px] text-amber-300 block">قيد الانتظار</span>
            <span className="text-xl font-black text-amber-400 font-mono tabular-nums mt-1 block">
              {stats.pending}
            </span>
          </div>
          <div className="bg-[#151824] border border-blue-500/20 rounded-2xl p-3.5">
            <span className="text-[11px] text-blue-300 block">جاري التجهيز</span>
            <span className="text-xl font-black text-blue-400 font-mono tabular-nums mt-1 block">
              {stats.processing}
            </span>
          </div>
          <div className="bg-[#151824] border border-emerald-500/20 rounded-2xl p-3.5">
            <span className="text-[11px] text-emerald-300 block">مكتمل</span>
            <span className="text-xl font-black text-emerald-400 font-mono tabular-nums mt-1 block">
              {stats.completed}
            </span>
          </div>
          <div className="col-span-2 sm:col-span-1 bg-[#151824] border border-red-500/25 rounded-2xl p-3.5">
            <span className="text-[11px] text-red-300 block">قيمة الطلبات</span>
            <span className="text-lg font-black text-white font-mono tabular-nums mt-1 block">
              {stats.totalValue.toLocaleString()} <span className="text-xs text-red-400 font-sans">د.ل</span>
            </span>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث برقم الطلب، اسم الزبون، رقم الهاتف، المدينة، أو اسم المنتج..."
              className="w-full bg-[#0e1017] border border-white/10 focus:border-red-500 rounded-xl py-2.5 pr-10 pl-4 text-white text-xs outline-none text-right"
            />
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          </div>

          <div className="md:col-span-3">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | Order['type'])}
              className="w-full bg-[#0e1017] border border-white/10 focus:border-red-500 rounded-xl py-2.5 px-3 text-white text-xs outline-none cursor-pointer"
            >
              <option value="all">كل أنواع الطلبات</option>
              <option value="gear">طلبات المعدات</option>
              <option value="pubg_uc">طلبات شدات UC</option>
              <option value="pubg_account">طلبات حسابات PUBG</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | Order['status'])}
              className="w-full bg-[#0e1017] border border-white/10 focus:border-red-500 rounded-xl py-2.5 px-3 text-white text-xs outline-none cursor-pointer"
            >
              <option value="all">كل الحالات</option>
              <option value="pending">قيد الانتظار</option>
              <option value="processing">جاري التجهيز</option>
              <option value="completed">مكتمل</option>
              <option value="cancelled">ملغي</option>
            </select>
          </div>
        </div>

        {/* Preservation Notice */}
        <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl px-4 py-2.5 flex items-center gap-2 text-[11px] text-emerald-300">
          <Shield className="w-4 h-4 flex-shrink-0 text-emerald-400" />
          <span>
            سجل الطلبات التاريخي محمي من الحذف لضمان عدم ضياع بيانات الزبائن؛ يمكنك تحديث حالة أي طلب ومزامنته مباشرة مع Google Sheets.
          </span>
        </div>

        {/* Orders List */}
        {filteredOrders.length === 0 ? (
          <div className="text-center py-12 bg-[#151824] border border-white/5 rounded-2xl space-y-2">
            <AlertCircle className="w-10 h-10 text-slate-600 mx-auto" />
            <h3 className="text-sm font-bold text-white">لا توجد طلبات مطابقة للبحث</h3>
            <p className="text-xs text-slate-400">
              اضغط على "تحديث الطلبات من Google Sheets" لجلب أحدث الطلبات الواردة من الموقع.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((order) => {
              const statusMeta = STATUS_META[order.status] || STATUS_META.pending;
              const isBusy = updatingOrderId === order.id;
              const waPhone = formatPhoneWa(order.phone);

              return (
                <div
                  key={order.id}
                  className="bg-[#151824] border border-white/10 hover:border-red-500/30 rounded-2xl p-4 sm:p-5 space-y-3 transition-all"
                >
                  {/* Top Row: ID, Type, Date, Status */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-xs sm:text-sm text-white bg-white/5 px-2.5 py-1 rounded-lg border border-white/10">
                        #{order.id}
                      </span>

                      {order.type === 'gear' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 text-[11px] font-bold">
                          <Package className="w-3.5 h-3.5" />
                          <span>معدات</span>
                        </span>
                      )}
                      {order.type === 'pubg_uc' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold">
                          <Zap className="w-3.5 h-3.5" />
                          <span>شدات UC</span>
                        </span>
                      )}
                      {order.type === 'pubg_account' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/15 border border-purple-500/30 text-purple-300 text-[11px] font-bold">
                          <Gamepad2 className="w-3.5 h-3.5" />
                          <span>حساب PUBG</span>
                        </span>
                      )}

                      {order.sheetSource && (
                        <span className="px-2 py-0.5 rounded-md bg-white/5 text-slate-400 text-[10px] border border-white/5">
                          ورقة: {order.sheetSource}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                      <Clock className="w-3.5 h-3.5 text-slate-500" />
                      <span>
                        {order.date
                          ? new Date(order.date).toLocaleString('ar-LY', {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '-'}
                      </span>
                    </div>
                  </div>

                  {/* Body: Customer & Items */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Customer Details */}
                    <div className="lg:col-span-5 space-y-1.5 text-xs">
                      <div className="font-bold text-white text-sm">
                        {order.customerName || 'زبون'}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-slate-300" dir="ltr">
                          {order.phone}
                        </span>
                        {order.altPhone && (
                          <span className="font-mono text-slate-400 text-[11px]" dir="ltr">
                            / احتياطي: {order.altPhone}
                          </span>
                        )}
                        {order.phone && (
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`tel:${order.phone}`}
                              className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 text-emerald-400 font-bold text-[10px] flex items-center gap-1"
                            >
                              <Phone className="w-3 h-3" />
                              <span>اتصال</span>
                            </a>
                            {waPhone && (
                              <a
                                href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                                  `مرحباً ${order.customerName || ''}، بخصوص طلبك رقم #${order.id} في متجر RTG Gear X`
                                )}`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2 py-0.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-bold text-[10px] flex items-center gap-1"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>واتساب</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      {(order.city || order.region || order.deliveryFee) && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 pt-1">
                          <Truck className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                          <span>
                            {order.city}
                            {order.region && order.region !== order.city
                              ? ` — ${order.region}`
                              : ''}
                          </span>
                          {order.deliveryFee && (
                            <span className="px-2 py-0.5 rounded bg-red-500/10 text-red-300 border border-red-500/20">
                              توصيل: {order.deliveryFee}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Items / Package / PUBG ID */}
                    <div className="lg:col-span-4 space-y-1.5 text-xs bg-[#0e1017] border border-white/5 rounded-xl p-3">
                      {order.items && order.items.length > 0 ? (
                        <div className="space-y-1">
                          {order.items.map((item, iIdx) => (
                            <div
                              key={`${order.id}-item-${iIdx}`}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="text-slate-200 font-bold truncate">
                                {item.productName} × {item.quantity}
                              </span>
                              {item.price > 0 && (
                                <span className="text-slate-400 font-mono tabular-nums flex-shrink-0">
                                  {(item.price * item.quantity).toLocaleString()} د.ل
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-200 font-bold">
                          {order.packageName || 'طلب مباشر'}
                        </div>
                      )}

                      {order.pubgId && (
                        <div className="text-[11px] text-amber-300 font-mono">
                          PUBG ID: {order.pubgId}
                        </div>
                      )}
                      {order.paymentMethod && (
                        <div className="text-[11px] text-slate-400">
                          الدفع: {order.paymentMethod}
                        </div>
                      )}
                      {order.notes && (
                        <div className="text-[11px] text-slate-400 border-t border-white/5 pt-1 mt-1">
                          ملاحظات: {order.notes}
                        </div>
                      )}
                    </div>

                    {/* Total & Status Selector */}
                    <div className="lg:col-span-3 flex flex-row lg:flex-col items-center lg:items-end justify-between gap-2">
                      <div className="text-right lg:text-left">
                        <span className="text-[10px] text-slate-400 block">الإجمالي</span>
                        <span className="text-lg font-black text-red-400 font-mono tabular-nums">
                          {Number(order.total || 0).toLocaleString()} د.ل
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isBusy && <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />}
                        <select
                          value={order.status}
                          disabled={isBusy}
                          onChange={(e) =>
                            handleStatusChange(order, e.target.value as Order['status'])
                          }
                          className={`px-3 py-2 rounded-xl text-xs font-bold border outline-none cursor-pointer transition-all bg-[#0e1017] ${statusMeta.badgeClass}`}
                        >
                          <option value="pending" className="bg-[#12141e] text-amber-300">
                            قيد الانتظار
                          </option>
                          <option value="processing" className="bg-[#12141e] text-blue-300">
                            جاري التجهيز
                          </option>
                          <option value="completed" className="bg-[#12141e] text-emerald-300">
                            مكتمل
                          </option>
                          <option value="cancelled" className="bg-[#12141e] text-red-300">
                            ملغي
                          </option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
