import React, { useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import toast from 'react-hot-toast';
import { Header } from './components/Header';
import { Stepper } from './components/Stepper';
import { AlertBanner } from './components/AlertBanner';
import { UploadSection } from './components/UploadSection';
import { ReceiptPreview } from './components/ReceiptPreview';
import { Footer } from './components/Footer';
import { TaxChecker } from './components/TaxChecker';
import { Calculator, FileSpreadsheet } from 'lucide-react';

import { extractTextFromPdf, extractTextFromImage, parseInvoiceData, mergeInvoiceData, removeInvoiceData, appendInvoiceData, prepareSingleSampleInvoice } from './utils/extractor';
import { generateKwitansiExcel } from './utils/excelGenerator';
import { sampleInvoices } from './data/sampleInvoices';
import { isReceiptDownloaded } from './utils/downloadState';
import { initGlobalClickSound, setDawnMuted, getDawnMuted, playDawnSound } from './utils/dawnSound';

export default function App() {
  const [activeTool, setActiveTool] = useState('receipt');
  const [currentStep, setCurrentStep] = useState(1);
  const [invoiceFile, setInvoiceFile] = useState(null);
  const [invoiceFiles, setInvoiceFiles] = useState([]);
  const [fileResults, setFileResults] = useState([]);

  const [extractedData, setExtractedData] = useState(null);
  const editedFields = useRef(new Set());
  const [isProcessing, setIsProcessing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [downloadedData, setDownloadedData] = useState(null);
  const isGenerated = isReceiptDownloaded(extractedData, downloadedData);
  const [isSoundMuted, setIsSoundMuted] = useState(false);

  useEffect(() => {
    setIsSoundMuted(getDawnMuted());
    const cleanup = initGlobalClickSound();
    return cleanup;
  }, []);

  const handleToggleSound = () => {
    const next = !isSoundMuted;
    setIsSoundMuted(next);
    setDawnMuted(next);
    if (!next) {
      playDawnSound().catch(() => {});
    }
  };

  const processFiles = async (filesToAdd, existingResults = []) => {
    const list = Array.isArray(filesToAdd) ? filesToAdd : Array.from(filesToAdd || []);
    if (list.length === 0) return;

    setIsProcessing(true);
    setOcrProgress(0);
    setDownloadedData(null);

    try {
      const newResults = [...existingResults];

      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        let rawText = '';
        const ext = file.name.split('.').pop().toLowerCase();

        if (ext === 'pdf') {
          rawText = await extractTextFromPdf(file, (p) => setOcrProgress(p));
        } else if (['png', 'jpg', 'jpeg'].includes(ext)) {
          rawText = await extractTextFromImage(file, (p) => setOcrProgress(p), { forInvoice: true });
        } else {
          continue;
        }

        const parsed = parseInvoiceData(rawText, file.name);
        newResults.push({
          file,
          name: file.name,
          size: file.size,
          rawText,
          parsed
        });
      }

      setFileResults(newResults);
      setInvoiceFiles(newResults.map(r => r.file || { name: r.name, size: r.size }));
      setInvoiceFile(newResults[0]?.file || (newResults[0] ? { name: newResults[0].name, size: newResults[0].size } : null));

      const parsedList = newResults.map(r => r.parsed);
      if (existingResults.length > 0) {
        const fields = new Set(editedFields.current);
        setExtractedData(current => appendInvoiceData(current, parsedList, existingResults.length, fields));
      } else {
        editedFields.current.clear();
        setExtractedData(mergeInvoiceData(parsedList));
      }
      setCurrentStep(2);
    } catch (err) {
      toast.error(`Gagal mengekstrak berkas: ${err.message || 'Terjadi kesalahan'}`);
    } finally {
      setIsProcessing(false);
      setOcrProgress(0);
    }
  };

  const handleInvoiceUploaded = (files) => {
    processFiles(files, []);
  };

  const handleAddMoreFiles = (files) => {
    processFiles(files, fileResults);
  };

  const handleRemoveInvoiceFile = (index) => {
    const updatedResults = fileResults.filter((_, idx) => idx !== index);
    const retainedEdits = new Set(['feeAllocationMethod', 'keteranganBarangRekap']
      .filter(field => editedFields.current.has(field)));
    editedFields.current.clear();
    setFileResults(updatedResults);
    setDownloadedData(null);
    setInvoiceFiles(updatedResults.map(r => r.file || { name: r.name, size: r.size }));
    setInvoiceFile(updatedResults[0]?.file || (updatedResults[0] ? { name: updatedResults[0].name, size: updatedResults[0].size } : null));

    if (updatedResults.length > 0) {
      retainedEdits.forEach(field => editedFields.current.add(field));
      const parsedList = updatedResults.map(r => r.parsed);
      setExtractedData(current => removeInvoiceData(current, parsedList, index, retainedEdits));
    } else {
      setExtractedData(null);
      setCurrentStep(1);
    }
  };

  const handleQuickExtract = () => {
    setActiveTool('receipt');
    const sample = sampleInvoices[0];
    handleSelectSample(sample);
  };

  const handleSelectSample = (sample) => {
    setIsProcessing(true);
    setTimeout(() => {
      editedFields.current.clear();
      if (sample.isBundle && Array.isArray(sample.bundleList)) {
        const parsedBundle = sample.bundleList.map(s => ({
          ...parseInvoiceData(s.rawText, s.filename),
          ...s
        }));
        const merged = mergeInvoiceData(parsedBundle);
        const bundleItems = sample.bundleList.map(s => ({
          file: null,
          name: s.filename,
          size: 45000,
          rawText: s.rawText,
          parsed: { ...parseInvoiceData(s.rawText, s.filename), ...s }
        }));
        setFileResults(bundleItems);
        setInvoiceFiles(bundleItems.map(b => ({ name: b.name, size: b.size })));
        setInvoiceFile({ name: sample.filename, size: 90000 });
        setExtractedData(merged);
      } else {
        const parsed = prepareSingleSampleInvoice(sample);
        const singleItem = {
          file: null,
          name: sample.filename,
          size: 48200,
          rawText: sample.rawText,
          parsed
        };
        setFileResults([singleItem]);
        setInvoiceFiles([{ name: sample.filename, size: 48200 }]);
        setInvoiceFile({ name: sample.filename, size: 48200 });
        setExtractedData(parsed);
      }
      setCurrentStep(2);
      setIsProcessing(false);
      setDownloadedData(null);
    }, 300);
  };

  const handleDataChange = (field, value) => {
    editedFields.current.add(field);
    setExtractedData((prev) => ({
      ...prev,
      [field]: value,
      ...(prev?.appendedIdentityParts?.[field] && {
        appendedIdentityParts: { ...prev.appendedIdentityParts, [field]: undefined }
      })
    }));
  };

  const handleDownloadExcel = async () => {
    if (!extractedData) return;
    setIsProcessing(true);
    setCurrentStep(3);

    try {
      const result = await generateKwitansiExcel(extractedData);
      result.download();

      setDownloadedData({ receiptData: extractedData });
      setCurrentStep(4);

      try {
        confetti({
          particleCount: 60,
          spread: 70,
          origin: { y: 0.8 },
          colors: ['#10b981', '#f43f5e', '#3b82f6', '#f59e0b']
        });
      } catch {
      }
    } catch (err) {
      toast.error(`Gagal membuat file Excel: ${err.message}`);
      setCurrentStep(2);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-canvas text-slate-800 flex flex-col font-sans selection:bg-rose-600 selection:text-white overflow-hidden">

      <div className="relative z-10 flex flex-col min-h-screen">
        <Header
          onQuickExtract={handleQuickExtract}
          isSoundMuted={isSoundMuted}
          onToggleSound={handleToggleSound}
        />

        <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-7 flex flex-col">
          <nav className="mb-6 flex w-fit max-w-full gap-1 rounded-2xl border border-line bg-surface p-1.5" aria-label="Fitur Kwitanku">
            {[
              ['receipt', FileSpreadsheet, 'Buat Kwitansi'],
              ['tax', Calculator, 'Cek PPN & DPP'],
            ].map(([key, Icon, label]) => (
              <button key={key} type="button" aria-pressed={activeTool === key} onClick={() => setActiveTool(key)} className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs sm:px-4 sm:text-sm transition-colors ${activeTool === key ? 'border-blue-700 bg-blue-700 text-white' : 'border-transparent text-slate-600 hover:bg-slate-100/60 hover:text-blue-800'}`}>
                <Icon size={16} />{label}
              </button>
            ))}
          </nav>
          <div hidden={activeTool !== 'tax'}><TaxChecker /></div>
          <div hidden={activeTool !== 'receipt'}>
          <Stepper
            currentStep={currentStep}
            onStepClick={(step) => {
              if (extractedData || step === 1) setCurrentStep(step);
            }}
          />

          <AlertBanner />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-7 items-start mt-2 sm:mt-3">
            <div className="lg:col-span-6 flex flex-col">
              <UploadSection
                invoiceFile={invoiceFile}
                invoiceFiles={invoiceFiles}
                extractedData={extractedData}
                isProcessing={isProcessing}
                ocrProgress={ocrProgress}
                onInvoiceUploaded={handleInvoiceUploaded}
                onAddMoreFiles={handleAddMoreFiles}
                onRemoveInvoiceFile={handleRemoveInvoiceFile}
                onDataChange={handleDataChange}
                onSelectSample={handleSelectSample}
                sampleList={sampleInvoices}
              />
            </div>

            <div className="lg:col-span-6 flex flex-col">
              <ReceiptPreview
                data={extractedData}
                isProcessing={isProcessing}
                isGenerated={isGenerated}
                onDownloadExcel={handleDownloadExcel}
              />
            </div>
          </div>
          </div>
        </main>

        <Footer />
      </div>

    </div>
  );
}
