import React, { useRef, useState } from 'react';
import { TiltCard } from './TiltCard';
import { FileText, FileSpreadsheet, UploadCloud, CheckCircle2, AlertCircle, RefreshCw, Sparkles, Layers, Sliders, Database, ShoppingBag, Plus, Trash2, Info, Hash, Calendar, Store, Tag, Building2, MapPin, User, UserCheck, CreditCard, Loader2 } from 'lucide-react';
import { allocateOtherFeesPerInvoice, deleteReceiptItem, sumAllocatedItemFees, updateReceiptItem } from '../utils/extractor';
import { formatRupiah, formatUnitPrice } from '../utils/terbilang';
import { generateKwitansiFilename } from '../utils/excelGenerator';
import { calculateRekap, DEFAULT_CANCELLATION_REASON } from '../utils/rekap';
import { getCustomRekapColumnLabel, optionalRekapColumns } from '../utils/rekapColumns';
import { formatSampleInvoiceLabel } from '../utils/sampleInvoiceLabel';

export function UploadSection({
  invoiceFile,
  invoiceFiles = [],
  extractedData,
  isProcessing,
  ocrProgress,
  onInvoiceUploaded,
  onAddMoreFiles,
  onRemoveInvoiceFile,
  onDataChange,
  onSelectSample,
  sampleList = []
}) {
  const invoiceInputRef = useRef(null);
  const moreInvoiceInputRef = useRef(null);

  const [invoiceDragOver, setInvoiceDragOver] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [activeTab, setActiveTab] = useState('invoice_items');
  const { items: rekapItems } = calculateRekap(extractedData || {});
  const omittedRekapColumns = extractedData?.omittedRekapColumns ?? [];
  const customRekapColumns = extractedData?.customRekapColumns ?? [];

  const validateAndProcessInvoices = (files, isAddingMore = false) => {
    const list = Array.isArray(files) ? files : Array.from(files || []);
    if (list.length === 0) return;

    const allowed = ['pdf', 'png', 'jpg', 'jpeg'];
    const valid = [];
    const invalid = [];

    list.forEach(f => {
      const ext = f.name.split('.').pop().toLowerCase();
      if (allowed.includes(ext)) {
        valid.push(f);
      } else {
        invalid.push(f.name);
      }
    });

    if (invalid.length > 0) {
      setUploadError(`Berkas tidak didukung: ${invalid.join(', ')}. Mohon gunakan .pdf, .png, atau .jpg.`);
    } else {
      setUploadError('');
    }

    if (valid.length > 0) {
      if (isAddingMore && onAddMoreFiles) {
        onAddMoreFiles(valid);
      } else {
        onInvoiceUploaded(valid);
      }
    }
  };

  const handleInvoiceDrop = (e) => {
    e.preventDefault();
    setInvoiceDragOver(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      validateAndProcessInvoices(Array.from(files), false);
    }
  };

  const handleInvoiceSelect = (e) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      validateAndProcessInvoices(Array.from(files), false);
    }
    e.target.value = '';
  };

  const handleMoreInvoiceDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      validateAndProcessInvoices(Array.from(files), true);
    }
  };

  const handleMoreInvoiceSelect = (e) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      validateAndProcessInvoices(Array.from(files), true);
    }
    e.target.value = '';
  };

  const handleFeeAllocationChange = (method) => {
    if (!extractedData) return;
    const newItems = allocateOtherFeesPerInvoice(extractedData.items, method);
    const newTotal = newItems.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
    onDataChange('feeAllocationMethod', method);
    onDataChange('items', newItems);
    onDataChange('totalAmount', newTotal);
    onDataChange('productDescription', newItems.map(it => it.name).join(', '));
  };

  const handleItemFieldChange = (index, field, value) => {
    if (!extractedData || !extractedData.items) return;
    const updated = [...extractedData.items];
    updated[index] = updateReceiptItem(updated[index], field, value);
    const newTotal = updated.reduce((acc, it) => acc + (Number(it.total) || 0), 0);

    onDataChange('items', updated);
    onDataChange('totalAmount', newTotal);
    onDataChange('productDescription', updated.map(it => it.name).join(', '));
  };

  const handleAddItem = () => {
    if (!extractedData) return;
    const currentItems = extractedData.items || [];
    const newItem = {
      id: `item-${Date.now()}`,
      name: 'Item Tambahan',
      fullName: 'Item Tambahan',
      qty: 1,
      unit: 'Pcs',
      basePrice: 0,
      baseTotal: 0,
      extraFee: 0,
      unitPrice: 0,
      total: 0
    };
    const updated = [...currentItems, newItem];
    onDataChange('items', updated);
    onDataChange('productDescription', updated.map(it => it.name).join(', '));
  };

  const handleItemCancellationChange = (index, changes) => {
    onDataChange('items', extractedData.items.map((item, idx) => idx === index ? { ...item, ...changes } : item));
  };

  const handleDeleteItem = (index) => {
    if (!extractedData || !extractedData.items || extractedData.items.length <= 1) return;
    const updated = deleteReceiptItem(extractedData.items, index, extractedData.feeAllocationMethod);
    const newTotal = updated.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
    onDataChange('items', updated);
    onDataChange('totalAmount', newTotal);
    onDataChange('productDescription', updated.map(it => it.name).join(', '));
  };

  const handleAddRekapColumn = () => {
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    onDataChange('customRekapColumns', [...customRekapColumns, { id, label: '' }]);
  };

  const handleEditRekapColumn = (id, label) => {
    onDataChange('customRekapColumns', customRekapColumns.map(column =>
      column.id === id ? { ...column, label } : column));
  };

  const handleRemoveRekapColumn = (id) => {
    onDataChange('customRekapColumns', customRekapColumns.filter(column => column.id !== id));
    if (!extractedData.items?.some(item => Object.hasOwn(item.customRekapValues ?? {}, id))) return;
    onDataChange('items', extractedData.items.map(item => {
      if (!item.customRekapValues) return item;
      const customRekapValues = { ...item.customRekapValues };
      delete customRekapValues[id];
      return { ...item, customRekapValues };
    }));
  };

  const handleEditRekapValue = (index, id, value) => {
    const items = extractedData.items?.length ? extractedData.items : rekapItems;
    onDataChange('items', items.map((item, itemIndex) => itemIndex === index
      ? { ...item, customRekapValues: { ...item.customRekapValues, [id]: value } }
      : item));
  };

  return (
    <div className="flex flex-col gap-3.5 sm:gap-4 w-full">
      <div className="grid grid-cols-1">

        <TiltCard maxTilt={6} className="rounded-2xl">
          <div className="surface-card h-full flex flex-col rounded-2xl bg-surface border border-line p-4 sm:p-5 transition-colors duration-300 hover:border-rose-500/50">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-rose-700" />
                <span className="font-semibold text-blue-950 text-xs md:text-sm font-serif">Invoice E-Commerce</span>
              </div>
              <div className="flex items-center gap-1.5">
                {invoiceFiles && invoiceFiles.length > 1 && (
                  <span className="bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider shadow-sm">
                    {invoiceFiles.length} BERKAS
                  </span>
                )}
                <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-sm">
                  WAJIB
                </span>
              </div>
            </div>

            <div
              onDragOver={(e) => { e.preventDefault(); setInvoiceDragOver(true); }}
              onDragLeave={() => setInvoiceDragOver(false)}
              onDrop={handleInvoiceDrop}
              onClick={() => {
                if (!invoiceFiles || invoiceFiles.length === 0) {
                  invoiceInputRef.current?.click();
                }
              }}
              className={`flex-1 flex flex-col justify-center p-4 rounded-xl border-2 border-dashed transition-all min-h-[170px] ${
                invoiceDragOver
                  ? 'border-rose-500 bg-rose-50 scale-[0.99]'
                  : invoiceFiles && invoiceFiles.length > 0
                  ? 'border-blue-200 bg-blue-50'
                  : 'border-line hover:border-rose-500/60 bg-surface hover:bg-surface cursor-pointer'
              }`}
            >
              <input
                type="file"
                ref={invoiceInputRef}
                onChange={handleInvoiceSelect}
                accept=".pdf,.png,.jpg,.jpeg"
                multiple
                className="hidden"
              />
              <input
                type="file"
                ref={moreInvoiceInputRef}
                onChange={handleMoreInvoiceSelect}
                accept=".pdf,.png,.jpg,.jpeg"
                multiple
                className="hidden"
              />

              {invoiceFiles && invoiceFiles.length > 0 ? (
                <div className="w-full flex flex-col gap-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-medium text-slate-700 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-blue-700" />
                      {invoiceFiles.length} Berkas ({((invoiceFiles.reduce((acc, f) => acc + (f.size || 0), 0)) / 1024).toFixed(1)} KB)
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        moreInvoiceInputRef.current?.click();
                      }}
                      className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-50 text-[10px] text-rose-700 border border-rose-200 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Tambah Berkas</span>
                    </button>
                  </div>

                  <div className="flex flex-col gap-1.5 max-h-[110px] overflow-y-auto pr-1">
                    {invoiceFiles.map((f, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-surface border border-line text-[11px] text-slate-700 shadow-sm"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className="px-1.5 py-0.2 rounded bg-rose-50 border border-rose-200 text-[9px] font-mono text-rose-700 uppercase shrink-0">
                            {f.name.split('.').pop()}
                          </span>
                          <span className="truncate font-medium text-slate-800 text-xs">{f.name}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] text-slate-600 font-mono">
                            {f.size ? `${(f.size / 1024).toFixed(0)} KB` : ''}
                          </span>
                          {onRemoveInvoiceFile && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveInvoiceFile(idx);
                              }}
                              className="p-1 rounded text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Hapus berkas ini"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center">
                  <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-3 bg-rose-50 text-rose-700 border border-rose-200 animate-float-3d">
                    {isProcessing ? (
                      <RefreshCw className="w-5 h-5 animate-spin text-rose-700" />
                    ) : (
                      <UploadCloud className="w-6 h-6 text-rose-700" />
                    )}
                  </div>
                  <p className="text-blue-950 font-medium text-xs md:text-sm text-center">
                    Klik atau seret berkas invoice ke sini
                  </p>
                  <p className="text-[11px] text-slate-600 text-center mt-1">
                    Bisa unggah lebih dari 1 file sekaligus (PDF / PNG / JPG)
                  </p>
                  <div className="flex items-center gap-1.5 mt-3.5">
                    <span className="px-2 py-0.5 rounded bg-slate-50 border border-line text-[10px] font-mono text-slate-700 shadow-sm">
                      PDF
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-50 border border-line text-[10px] font-mono text-slate-700 shadow-sm">
                      PNG
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-50 border border-line text-[10px] font-mono text-slate-700 shadow-sm">
                      JPG
                    </span>
                    <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-[10px] font-mono text-rose-700 shadow-sm font-semibold">
                      MULTI-FILE
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </TiltCard>

      </div>

      {uploadError && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs text-left shadow-sm animate-bounce">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {isProcessing && ocrProgress > 0 && (
        <div className="rounded-xl bg-surface border border-line p-3.5 flex flex-col gap-2 shadow-sm">
          <div className="flex justify-between text-xs text-slate-700">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-rose-700 animate-spin" />
              Membaca gambar (OCR Tesseract client-side)...
            </span>
            <span className="font-mono text-rose-700 font-bold">{ocrProgress}%</span>
          </div>
          <div className="w-full bg-slate-100/80 h-2 rounded-full overflow-hidden p-0.5 border border-line">
            <div
              className="bg-gradient-to-r from-rose-700 via-amber-700 to-blue-700 h-full rounded-full transition-all duration-300"
              style={{ width: `${ocrProgress}%` }}
            />
          </div>
        </div>
      )}

      {!extractedData && !isProcessing && (
        <div className="flex items-center justify-center gap-2 py-2 text-xs text-slate-600 font-medium text-center">
          <Info className="w-3.5 h-3.5 text-rose-600 shrink-0 animate-pulse" />
          <span>Unggah berkas invoice untuk memulai ekstraksi otomatis</span>
        </div>
      )}

      <div className="surface-card rounded-2xl bg-surface border border-line p-4 sm:p-5 flex flex-col gap-2 text-left shadow-sm">
        <div className="flex items-center justify-between text-[11px] text-slate-600">
          <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-800 font-serif">
            <Layers className="w-3.5 h-3.5 text-blue-700" />
            Coba Sampel Invoice E-Commerce (1-Klik)
          </span>
          <span className="text-[10px] text-slate-600">Langsung uji tanpa upload</span>
        </div>

        <div className="flex flex-wrap gap-2">
          {sampleList.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onSelectSample(sample)}
              className={`px-3 py-1.5 rounded-lg motion-safe:active:scale-95 border text-xs transition-all flex items-center gap-1.5 shadow-sm cursor-pointer ${
                sample.isBundle
                  ? 'bg-blue-50 hover:bg-blue-50 border-blue-200 hover:border-blue-500 text-blue-700'
                  : 'bg-surface hover:bg-slate-100/80 border-line hover:border-line text-slate-800'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${
                sample.isBundle ? 'bg-blue-400' :
                sample.platform === 'Tokopedia' ? 'bg-blue-400' :
                sample.platform === 'Shopee' ? 'bg-orange-500' : 'bg-red-500'
              }`} />
              <span className="font-medium">{sample.platform}</span>
              <span className="text-[10px] text-slate-600">
                {formatSampleInvoiceLabel(sample)}
              </span>
              {sample.isBundle && (
                <span className="px-1.5 py-0.2 rounded bg-blue-50 border border-blue-200 text-[9px] font-bold text-blue-700">
                  MULTI
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {extractedData && (
        <div className="surface-card rounded-2xl bg-surface border border-line p-4 sm:p-5 text-left flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-line pb-3 gap-2.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-700 animate-pulse shrink-0" />
              <span className="text-blue-950 font-semibold text-xs md:text-sm font-serif">Data Berhasil Diekstrak</span>
              <span className="bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-bold px-2 py-0.5 rounded uppercase shadow-sm">
                {extractedData.platform}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-surface p-1 rounded-lg border border-line w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActiveTab('invoice_items')}
                className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-all ${
                  activeTab === 'invoice_items'
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'text-slate-600 hover:text-blue-800'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Invoice & Produk</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('manual_budget')}
                className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-all ${
                  activeTab === 'manual_budget'
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'text-slate-600 hover:text-blue-800'
                }`}
              >
                <Database className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Input Manual (BRIN)</span>
              </button>
            </div>
          </div>

          {activeTab === 'invoice_items' && (
            <div className="flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
                <div>
                  <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                    <Hash className="w-3.5 h-3.5 text-rose-700" />
                    <span>Nomor Invoice:</span>
                  </label>
                  <input
                    type="text"
                    value={extractedData.invoiceNumber}
                    onChange={(e) => onDataChange('invoiceNumber', e.target.value)}
                    className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div>
                  <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                    <Calendar className="w-3.5 h-3.5 text-rose-700" />
                    <span>Tanggal Transaksi:</span>
                  </label>
                  <input
                    type="text"
                    value={extractedData.transactionDate}
                    onChange={(e) => onDataChange('transactionDate', e.target.value)}
                    className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div>
                  <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                    <Store className="w-3.5 h-3.5 text-rose-700" />
                    <span>Nama Toko / Seller:</span>
                  </label>
                  <input
                    type="text"
                    value={extractedData.sellerName}
                    onChange={(e) => onDataChange('sellerName', e.target.value)}
                    className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div>
                  <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                    <Tag className="w-3.5 h-3.5 text-rose-700" />
                    <span>Pembelian Ke-:</span>
                  </label>
                  <input
                    type="text"
                    placeholder="misal: 1 atau 35-36"
                    value={extractedData.pembelianKe || ''}
                    onChange={(e) => onDataChange('pembelianKe', e.target.value)}
                    className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-surface border border-line text-xs">
                <span className="text-slate-600 flex items-center gap-1.5 font-medium">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" />
                  Format Nama File Excel Hasil:
                </span>
                <span className="font-mono text-blue-700 font-bold bg-blue-50 px-2.5 py-0.5 rounded border border-blue-200 break-all text-[11px] sm:text-xs">
                  {generateKwitansiFilename(extractedData)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-surface border border-line flex flex-col gap-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-line pb-2">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-3.5 h-3.5 text-amber-700" />
                    <span className="text-xs font-semibold text-slate-800">
                      Aturan Alokasi Biaya Lainnya (Ongkir / Layanan: {formatRupiah(sumAllocatedItemFees(extractedData.items))})
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:flex items-center gap-1.5 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => handleFeeAllocationChange('split_equal')}
                      className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded text-[10.5px] sm:text-[11px] font-medium transition-all text-center justify-center ${
                        extractedData.feeAllocationMethod === 'split_equal'
                          ? 'bg-blue-700 text-white font-bold shadow-sm'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-100'
                      }`}
                      title="Biaya dibagi rata ke seluruh produk, lalu ditambahkan ke harga per produk"
                    >
                      Bagi Rata (N)
                    </button>

                    <button
                      type="button"
                      onClick={() => handleFeeAllocationChange('first_item_only')}
                      className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded text-[10.5px] sm:text-[11px] font-medium transition-all text-center justify-center ${
                        extractedData.feeAllocationMethod === 'first_item_only'
                          ? 'bg-blue-700 text-white font-bold shadow-sm'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-100'
                      }`}
                      title="Semua biaya lainnya dibebankan ke produk nomor 1"
                    >
                      Beban Produk 1
                    </button>
                  </div>
                </div>

                {extractedData.sourceFiles && extractedData.sourceFiles.length > 1 && (
                  <div className="px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-blue-700 font-medium">
                      <Layers className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                      <span>Rincian Gabungan dari {extractedData.sourceFiles.length} Berkas Invoice</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {extractedData.sourceFiles.map((sf, idx) => (
                        <span key={idx} className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-mono text-blue-700">
                          {sf.name} ({sf.itemCount} barang)
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto rounded-lg -mx-1 sm:mx-0">
                  <table className="w-full text-left text-[11px] border-collapse min-w-[540px]">
                    <thead>
                      <tr className="border-b border-line text-slate-600">
                        <th className="py-1 px-1.5 text-center w-8">No</th>
                        <th className="py-1 px-2">Nama Barang (Sheet Rekap)</th>
                        <th className="py-1 px-1 text-center w-14">Qty</th>
                        <th className="py-1 px-1 text-center w-14">Satuan</th>
                        <th className="py-1 px-2 text-right w-24">Harga Satuan</th>
                        <th className="py-1 px-2 text-right w-28">Nominal (Rp)</th>
                        <th className="py-1 px-1 text-center w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {(extractedData.items || []).map((item, idx) => (
                        <tr key={item.id || idx} className={`transition-colors ${item.cancelled ? 'bg-rose-50' : 'hover:bg-slate-100/30'}`}>
                          <td className="py-1.5 px-1.5 text-center text-slate-600 font-mono">{idx + 1}</td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={item.name}
                              onChange={(e) => handleItemFieldChange(idx, 'name', e.target.value)}
                              className={`w-full bg-field border border-line rounded px-2 py-1 text-[11px] focus:outline-none focus:border-rose-500 ${item.cancelled ? 'text-rose-700' : 'text-blue-950'}`}
                            />
                            {item.sourceFile && (
                              <span className="block text-[9.5px] text-blue-700/80 font-mono mt-0.5 truncate max-w-[280px]">
                                Berkas: {item.sourceFile}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleItemCancellationChange(idx, { cancelled: !item.cancelled })}
                              className="mt-1 whitespace-nowrap rounded border border-rose-200 px-1.5 py-1 text-rose-700 hover:bg-rose-50"
                            >
                              {item.cancelled ? 'Aktifkan kembali' : 'Batalkan barang'}
                            </button>
                            {item.cancelled && (
                              <label className="mt-1 block text-rose-700">
                                Alasan pembatalan
                                <input
                                  type="text"
                                  value={item.cancellationReason ?? DEFAULT_CANCELLATION_REASON}
                                  placeholder={DEFAULT_CANCELLATION_REASON}
                                  onChange={(e) => handleItemCancellationChange(idx, { cancellationReason: e.target.value })}
                                  className="block w-full bg-field border border-rose-200 rounded px-2 py-1 focus:outline-none focus:border-rose-500"
                                />
                              </label>
                            )}
                          </td>
                          <td className="py-1.5 px-1 text-center">
                            <input
                              type="number"
                              min="1"
                              value={item.qty}
                              onChange={(e) => handleItemFieldChange(idx, 'qty', Number(e.target.value) || 1)}
                              className="w-12 text-center bg-field border border-line rounded px-1 py-1 text-blue-950 text-[11px] focus:outline-none focus:border-rose-500"
                            />
                          </td>
                          <td className="py-1.5 px-1 text-center">
                            <input
                              type="text"
                              value={item.unit || 'Pcs'}
                              onChange={(e) => handleItemFieldChange(idx, 'unit', e.target.value)}
                              className="w-12 text-center bg-field border border-line rounded px-1 py-1 text-blue-950 text-[11px] focus:outline-none focus:border-rose-500"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <span className="text-slate-700 font-mono font-medium">
                              {formatUnitPrice(rekapItems[idx].unitPrice)}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <input
                              type="number"
                              value={item.total}
                              onChange={(e) => handleItemFieldChange(idx, 'total', Number(e.target.value) || 0)}
                              className="w-24 text-right bg-field border border-line rounded px-2 py-1 text-blue-700 font-bold font-mono text-[11px] focus:outline-none focus:border-blue-500"
                            />
                          </td>
                          <td className="py-1.5 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(idx)}
                              disabled={extractedData.items.length <= 1}
                              className={`p-1 rounded text-slate-600 hover:text-red-700 transition-colors ${
                                extractedData.items.length <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-surface border border-line hover:border-line text-[11px] text-slate-700 transition-all cursor-pointer w-full sm:w-auto"
                  >
                    <Plus className="w-3 h-3 text-blue-700" />
                    <span>Tambah Baris Barang</span>
                  </button>

                  <div className="flex items-center justify-between sm:justify-end gap-2 text-xs">
                    <span className="text-slate-600">Total Terkalkulasi:</span>
                    <span className="font-mono font-bold text-blue-700 text-sm">
                      {formatRupiah(extractedData.totalAmount || 0)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'manual_budget' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-xs">
              <fieldset className="sm:col-span-2 border border-line rounded-lg p-2.5">
                <legend className="px-1 font-semibold text-slate-700">Kolom opsional Rekap</legend>
                <p className="mb-2 text-slate-600">Hapus atau pulihkan kolom pada Rekap. Lembar Kwitansi dan tanggal tanda tangan tidak berubah.</p>
                <div className="flex flex-wrap gap-2">
                  {optionalRekapColumns.map(({ key, label }) => {
                    const omitted = omittedRekapColumns.includes(key);
                    const Icon = omitted ? RefreshCw : Trash2;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onDataChange('omittedRekapColumns', omitted
                          ? omittedRekapColumns.filter(column => column !== key)
                          : [...omittedRekapColumns, key])}
                        className="flex items-center gap-1.5 rounded-md border border-line px-2 py-1.5 text-slate-800 hover:border-rose-400 focus-visible:outline focus-visible:outline-rose-400"
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        {omitted ? 'Pulihkan' : 'Hapus'} {label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="sm:col-span-2 border border-line rounded-lg p-2.5">
                <legend className="px-1 font-semibold text-slate-700">Kolom tambahan Rekap</legend>
                <p className="mb-2 text-slate-600">Kolom baru muncul di sebelah kanan tabel Rekap. Isi nilainya untuk setiap barang.</p>
                {customRekapColumns.map((column, columnIndex) => {
                  const label = getCustomRekapColumnLabel(column);
                  return (
                    <div key={column.id} className="mb-2.5 space-y-2 rounded-md border border-line p-2">
                      <div className="flex items-end gap-2">
                        <label className="min-w-0 flex-1 text-slate-600">
                          Nama kolom {columnIndex + 1}
                          <input
                            type="text"
                            value={column.label}
                            placeholder="Contoh: Lokasi"
                            onChange={event => handleEditRekapColumn(column.id, event.target.value)}
                            className="mt-1 w-full rounded-md border border-line bg-field px-2 py-1.5 text-blue-950"
                          />
                        </label>
                        <button
                          type="button"
                          aria-label={`Hapus kolom tambahan ${columnIndex + 1}: ${label}`}
                          onClick={() => handleRemoveRekapColumn(column.id)}
                          className="rounded-md border border-line p-1.5 text-rose-700 hover:border-rose-400"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                      {rekapItems.map((item, itemIndex) => (
                        <label key={itemIndex} className="block text-slate-600">
                          {itemIndex + 1}. {item.name}
                          <input
                            type="text"
                            aria-label={`Isi kolom ${columnIndex + 1} untuk barang ${itemIndex + 1}: ${item.name}`}
                            value={item.customRekapValues?.[column.id] ?? ''}
                            onChange={event => handleEditRekapValue(itemIndex, column.id, event.target.value)}
                            className="mt-1 w-full rounded-md border border-line bg-field px-2 py-1.5 text-blue-950"
                          />
                        </label>
                      ))}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={handleAddRekapColumn}
                  className="flex items-center gap-1.5 rounded-md border border-line px-2 py-1.5 text-slate-800 hover:border-rose-400 focus-visible:outline focus-visible:outline-rose-400"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Tambah kolom
                </button>
              </fieldset>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <FileText className="w-3.5 h-3.5 text-rose-700" />
                  <span>Bukti No. (Sheet 1 Cell H4):</span>
                </label>
                <input
                  type="text"
                  value={extractedData.noBukti}
                  onChange={(e) => onDataChange('noBukti', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <CreditCard className="w-3.5 h-3.5 text-rose-700" />
                  <span>Mata Anggaran / Kode Akun:</span>
                </label>
                <input
                  type="text"
                  value={extractedData.mataAnggaran}
                  onChange={(e) => onDataChange('mataAnggaran', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <Layers className="w-3.5 h-3.5 text-rose-700" />
                  <span>Kode Output (Rekap):</span>
                </label>
                <input
                  type="text"
                  value={extractedData.kodeOutput}
                  onChange={(e) => onDataChange('kodeOutput', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <Calendar className="w-3.5 h-3.5 text-rose-700" />
                  <span>Tahun Anggaran:</span>
                </label>
                <input
                  type="text"
                  value={extractedData.tahunAnggaran}
                  onChange={(e) => onDataChange('tahunAnggaran', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <Building2 className="w-3.5 h-3.5 text-rose-700" />
                  <span>Terima Dari (Sheet 1 Cell E11):</span>
                </label>
                <input
                  type="text"
                  value={extractedData.terimaDari}
                  onChange={(e) => onDataChange('terimaDari', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <FileText className="w-3.5 h-3.5 text-rose-700" />
                  <span>Untuk Keperluan (Sheet 1 Cell E13):</span>
                </label>
                <textarea
                  rows={2}
                  value={extractedData.namaKegiatan}
                  onChange={(e) => onDataChange('namaKegiatan', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500 resize-none"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-rose-700" />
                  <span>Judul Pengadaan (Sheet Rekap Row 1):</span>
                </label>
                <input
                  type="text"
                  value={extractedData.judulPengadaanRekap}
                  onChange={(e) => onDataChange('judulPengadaanRekap', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <User className="w-3.5 h-3.5 text-rose-700" />
                  <span>Sub-Judul / a.n. Peneliti (Rekap Row 2):</span>
                </label>
                <input
                  type="text"
                  value={extractedData.subJudulPengadaanRekap}
                  onChange={(e) => onDataChange('subJudulPengadaanRekap', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <Info className="w-3.5 h-3.5 text-rose-700" />
                  <span>Keterangan Barang (Rekap):</span>
                </label>
                <input
                  type="text"
                  value={extractedData.keteranganBarangRekap}
                  onChange={(e) => onDataChange('keteranganBarangRekap', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <MapPin className="w-3.5 h-3.5 text-rose-700" />
                  <span>Kota Kwitansi & Rekap:</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Kota Kwitansi"
                    value={extractedData.kotaKwitansi}
                    onChange={(e) => onDataChange('kotaKwitansi', e.target.value)}
                    className="w-full bg-field border border-slate-300 rounded-lg px-2 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500"
                  />
                  <input
                    type="text"
                    placeholder="Kota Rekap"
                    value={extractedData.kotaRekap}
                    onChange={(e) => onDataChange('kotaRekap', e.target.value)}
                    className="w-full bg-field border border-slate-300 rounded-lg px-2 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <UserCheck className="w-3.5 h-3.5 text-rose-700" />
                  <span>Pejabat Menyetujui & NIP:</span>
                </label>
                <input
                  type="text"
                  placeholder="Nama Pejabat"
                  value={extractedData.pejabatMenyetujui}
                  onChange={(e) => onDataChange('pejabatMenyetujui', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500 mb-1"
                />
                <input
                  type="text"
                  placeholder="NIP"
                  value={extractedData.nipMenyetujui}
                  onChange={(e) => onDataChange('nipMenyetujui', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-600 font-medium flex items-center gap-1.5 mb-1">
                  <User className="w-3.5 h-3.5 text-rose-700" />
                  <span>Pejabat Membayarkan & NIP:</span>
                </label>
                <input
                  type="text"
                  placeholder="Nama Pejabat"
                  value={extractedData.pejabatMembayarkan}
                  onChange={(e) => onDataChange('pejabatMembayarkan', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 text-xs focus:outline-none focus:border-rose-500 mb-1"
                />
                <input
                  type="text"
                  placeholder="NIP"
                  value={extractedData.nipMembayarkan}
                  onChange={(e) => onDataChange('nipMembayarkan', e.target.value)}
                  className="w-full bg-field border border-slate-300 rounded-lg px-2.5 py-1.5 text-blue-950 font-mono text-xs focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
