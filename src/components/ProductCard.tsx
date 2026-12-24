import React, { useState } from 'react';
import { Product } from '../types';
import { useStore } from '../context/StoreContext';
import { soundEngine } from '../utils/soundEngine';
import { ShoppingCart, Check, Eye, ArrowLeft, ImageOff } from 'lucide-react';

interface ProductCardProps {
  product: Product;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product }) => {
  const { addToCart, openProductDetails } = useStore();
  const [added, setAdded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const handleAddToCart = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!product.inStock) return;
    soundEngine.playSuccessSound();
    addToCart(product, 1);
    setAdded(true);
    setTimeout(() => {
      setAdded(false);
    }, 2000);
  };

  const handleOpenDetails = () => {
    soundEngine.playButtonClick();
    openProductDetails(product);
  };

  return (
    <div
      id={`product-card-${product.id}`}
      className="group relative bg-[#12141e] hover:bg-[#161926] border border-white/10 hover:border-red-500/40 rounded-2xl sm:rounded-3xl p-2.5 sm:p-5 flex flex-col justify-between transition-all duration-300 shadow-xl shadow-black/40 hover:shadow-red-950/20"
    >
      {/* Category Tag */}
      <div className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 z-10 max-w-[75%]">
        <span className="inline-block truncate max-w-full px-2 py-0.5 sm:px-3 sm:py-1 bg-red-600/25 border border-red-500/40 text-red-400 text-[10px] sm:text-xs font-black rounded-full backdrop-blur-md shadow-sm">
          {product.category}
        </span>
      </div>

      {/* Product Image Container (Clickable) */}
      <div
        onClick={handleOpenDetails}
        className="relative w-full aspect-square rounded-xl sm:rounded-2xl overflow-hidden bg-black/40 mb-2.5 sm:mb-4 border border-white/5 flex items-center justify-center p-2 sm:p-4 cursor-pointer"
        title="اضغط لعرض كافة تفاصيل المنتج"
      >
        {!imgError && product.image ? (
          <img
            src={product.image}
            alt={product.name}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
            loading="lazy"
          />
        ) : (
          <div className="flex flex-col items-center justify-center text-slate-600 gap-1">
            <ImageOff className="w-7 h-7 sm:w-9 sm:h-9" />
            <span className="text-[10px] font-bold">RTG Gear X</span>
          </div>
        )}

        {!product.inStock && (
          <div className="absolute inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2">
            <span className="bg-red-600 text-white font-black text-[10px] sm:text-xs px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full shadow-lg text-center">
              نفذت الكمية
            </span>
          </div>
        )}
      </div>

      {/* Details */}
      <div className="flex-1 flex flex-col justify-between text-right space-y-2 sm:space-y-3">
        <div>
          <h3
            onClick={handleOpenDetails}
            className="text-xs sm:text-base lg:text-lg font-black text-white mb-1 sm:mb-2 group-hover:text-red-400 transition-colors leading-snug cursor-pointer hover:underline line-clamp-2 min-h-[2.25rem] sm:min-h-[2.75rem]"
            title={product.name}
          >
            {product.name}
          </h3>
          <p className="hidden sm:line-clamp-2 text-slate-300 text-xs sm:text-sm leading-relaxed font-medium">
            {product.description || 'معدة ألعاب احترافية عالية الجودة والأداء للألعاب التنافسية.'}
          </p>
        </div>

        {/* Price & Primary Action Buttons */}
        <div className="pt-2 sm:pt-3 border-t border-white/10 space-y-2 sm:space-y-3">
          <div className="flex items-center justify-between gap-1.5">
            <div className="text-right min-w-0">
              <div className="flex items-baseline gap-1">
                <span className="text-base sm:text-xl lg:text-2xl font-black text-white font-mono tabular-nums">
                  {product.price.toLocaleString()}
                </span>
                <span className="text-[10px] sm:text-xs text-red-400 font-bold font-sans">د.ل</span>
              </div>
              {product.oldPrice && (
                <span className="text-[10px] sm:text-xs text-slate-500 line-through font-mono tabular-nums block">
                  {product.oldPrice} د.ل
                </span>
              )}
            </div>

            {/* Quick Add to Cart Button */}
            <button
              id={`add-to-cart-${product.id}`}
              onClick={handleAddToCart}
              disabled={!product.inStock}
              className={`p-2 sm:px-3 sm:py-2 rounded-xl font-bold text-[11px] sm:text-xs flex items-center gap-1 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed shadow-md flex-shrink-0 cursor-pointer ${
                added
                  ? 'bg-emerald-600 text-white shadow-emerald-950/60'
                  : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
              }`}
              title={product.inStock ? 'إضافة سريعة إلى السلة' : 'غير متوفر بالمخزون'}
            >
              {added ? (
                <>
                  <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[3]" />
                  <span className="hidden sm:inline">تمت الإضافة</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-400" />
                  <span className="hidden sm:inline">للسلة</span>
                </>
              )}
            </button>
          </div>

          {/* Full Product Details Button */}
          <button
            id={`product-details-btn-${product.id}`}
            onClick={handleOpenDetails}
            className="w-full py-2 sm:py-2.5 px-2.5 sm:px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-[11px] sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 transition-all shadow-md shadow-red-950/50 hover:shadow-red-900/60 active:scale-95 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>تفاصيل المنتج</span>
            <ArrowLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5 hidden sm:inline" />
          </button>
        </div>
      </div>
    </div>
  );
};

