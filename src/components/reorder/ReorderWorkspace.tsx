"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Move, MoveDown, MoveUp, X } from "lucide-react";
import { useMemo, useState } from "react";

import { FileDropzone } from "@/components/shared/FileDropzone";
import { PageThumbnail } from "@/components/shared/PageThumbnail";
import { ProcessingResultStats } from "@/components/shared/ProcessingResultStats";
import { ProcessingSpinner } from "@/components/shared/ProcessingSpinner";
import { reorderPDF } from "@/lib/pdf/reorder";
import { buildPageFilename, downloadPDF, getFriendlyPdfError, loadPdfFile } from "@/lib/utils";
import type { PdfDocumentState } from "@/types/pdf";

function SortablePage({
  pageIndex,
  position,
  pdfBytes,
  canDelete,
  canMoveUp,
  canMoveDown,
  onDelete,
  onMove,
}: {
  pageIndex: number;
  position: number;
  pdfBytes: Uint8Array;
  canDelete: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onDelete?: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: pageIndex,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`relative ${isDragging ? "opacity-50" : ""}`}
    >
      {canDelete && onDelete ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute right-0 top-0 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-border bg-white text-ink shadow-md transition hover:bg-danger hover:text-white hover:border-danger dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-danger dark:hover:text-white"
          aria-label={`Remove page ${position}`}
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
      <PageThumbnail
        pdfBytes={pdfBytes}
        pageIndex={pageIndex}
        label={`Position ${position}`}
        className="touch-none"
      >
        <button
          type="button"
          className="secondary-button min-h-10 px-3"
          aria-label={`Move page ${position}`}
          {...attributes}
          {...listeners}
        >
          <Move className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="secondary-button min-h-10 w-10 px-2"
          aria-label={`Move page ${position} up`}
          title="Move page up"
          disabled={!canMoveUp}
          onClick={() => onMove(-1)}
        >
          <MoveUp className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="secondary-button min-h-10 w-10 px-2"
          aria-label={`Move page ${position} down`}
          title="Move page down"
          disabled={!canMoveDown}
          onClick={() => onMove(1)}
        >
          <MoveDown className="h-4 w-4" />
        </button>
      </PageThumbnail>
    </div>
  );
}

export function ReorderWorkspace({
  title,
  description,
}: {
  title?: string;
  description?: string;
} = {}) {
  const heading = title ?? "Reorder PDF Pages";
  const helperText =
    description ??
    "Drag pages into a new sequence, reset if needed, and download a reordered PDF when you are happy.";
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [document, setDocument] = useState<PdfDocumentState | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [activePage, setActivePage] = useState<number | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reorderStats, setReorderStats] = useState<{
    beforeSize: number;
    afterSize: number;
    pageCount: number;
    processingTimeMs: number;
    reductionPercent: number | null;
  } | null>(null);

  const hasChanges = useMemo(() => order.some((pageIndex, index) => pageIndex !== index), [order]);

  const handleFile = async (files: File[]) => {
    try {
      const nextDocument = await loadPdfFile(files[0]);
      setDocument(nextDocument);
      setOrder(Array.from({ length: nextDocument.pageCount }, (_, index) => index));
      setReorderStats(null);
      setError(null);
    } catch (err) {
      setError(getFriendlyPdfError(err));
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActivePage(Number(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActivePage(null);
    if (!over || active.id === over.id) {
      return;
    }

    setOrder((current) => {
      const oldIndex = current.indexOf(Number(active.id));
      const newIndex = current.indexOf(Number(over.id));
      return arrayMove(current, oldIndex, newIndex);
    });
  };

  const saveOrder = async () => {
    if (!document) return;
    setProcessing(true);
    setError(null);
    setReorderStats(null);

    const beforeSize = document.size;
    const pageCount = document.pageCount;
    const startMs = performance.now();
    try {
      const output = await reorderPDF(document.bytes, order);
      const afterSize = output.byteLength;
      const reductionPercent =
        afterSize < beforeSize ? Math.round(((beforeSize - afterSize) / beforeSize) * 100) : null;

      setReorderStats({
        beforeSize,
        afterSize,
        pageCount,
        processingTimeMs: performance.now() - startMs,
        reductionPercent,
      });
      downloadPDF(output, buildPageFilename(document.baseName, "reordered"));
    } catch (err) {
      setError(getFriendlyPdfError(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleDeletePage = (indexToRemove: number) => {
    setOrder((current) => current.filter((_, i) => i !== indexToRemove));
  };

  const handleMovePage = (pageIndex: number, direction: -1 | 1) => {
    setOrder((current) => {
      const oldIndex = current.indexOf(pageIndex);
      const newIndex = oldIndex + direction;
      if (oldIndex < 0 || newIndex < 0 || newIndex >= current.length) return current;
      return arrayMove(current, oldIndex, newIndex);
    });
  };

  return (
    <div className="page-wrap animate-fadeIn space-y-8">
      <section className="space-y-3">
        <h1 className="text-3xl font-bold">{heading}</h1>
        <p className="max-w-2xl text-ink-muted dark:text-slate-300">{helperText}</p>
      </section>

      {!document ? (
        <FileDropzone multiple={false} onFilesSelected={handleFile} showProBatchHint />
      ) : (
        <div className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <p className="font-semibold">{document.name}</p>
            <p className="text-sm text-ink-muted dark:text-slate-300">
                Drag pages, use the move controls, or use the keyboard to set the new page order.
            </p>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setDocument(null);
              setOrder([]);
              setReorderStats(null);
              setError(null);
            }}
          >
            Try another file
          </button>
        </div>
      )}

      {error ? (
        <div className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      ) : null}

      {document ? (
        <>
          <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <h2 className="font-semibold">Reorder pages</h2>
              <p className="text-sm text-ink-muted dark:text-slate-300">
                Current order updates live while you drag.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="secondary-button"
                disabled={!hasChanges}
                onClick={() => {
                  setOrder(Array.from({ length: document.pageCount }, (_, index) => index));
                }}
              >
                Reset Order
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={!hasChanges || processing}
                onClick={() => void saveOrder()}
              >
                Save New Order
              </button>
            </div>
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={order} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {order.map((pageIndex, index) => (
                  <SortablePage
                    key={pageIndex}
                    pageIndex={pageIndex}
                    position={index + 1}
                    pdfBytes={document.bytes}
                    canDelete={order.length > 1}
                    canMoveUp={index > 0}
                    canMoveDown={index < order.length - 1}
                    onDelete={() => handleDeletePage(index)}
                    onMove={(direction) => handleMovePage(pageIndex, direction)}
                  />
                ))}
              </div>
            </SortableContext>
            <DragOverlay>
              {activePage !== null ? (
                <PageThumbnail
                  pdfBytes={document.bytes}
                  pageIndex={activePage}
                  label={`Position ${order.indexOf(activePage) + 1}`}
                  className="shadow-md"
                />
              ) : null}
            </DragOverlay>
          </DndContext>
        </>
      ) : null}

      {reorderStats ? (
        <ProcessingResultStats
          beforeSize={reorderStats.beforeSize}
          afterSize={reorderStats.afterSize}
          afterLabel="Reordered"
          pageCount={reorderStats.pageCount}
          processingTimeMs={reorderStats.processingTimeMs}
          reductionPercent={reorderStats.reductionPercent}
        />
      ) : null}

      {processing ? <ProcessingSpinner label="Saving new page order..." /> : null}
    </div>
  );
}
