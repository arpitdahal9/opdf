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
import { ChevronDown, FileText, LayoutGrid, List, Move, MoveDown, MoveUp, Plus, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { FileDropzone } from "@/components/shared/FileDropzone";
import { PageThumbnail } from "@/components/shared/PageThumbnail";
import { ProcessingResultStats } from "@/components/shared/ProcessingResultStats";
import { ProcessingSpinner } from "@/components/shared/ProcessingSpinner";
import { FileSizeLimitBanner } from "@/components/shared/FileSizeLimitBanner";
import { UsageLimitModal } from "@/components/shared/UsageLimitModal";
import { mergeEditedPages } from "@/lib/pdf/merge";
import {
  createPageItemsFromDocuments,
  updatePageItemRotation,
} from "@/lib/pdf/page-editor";
import {
  FREE_MAX_FILE_SIZE_BYTES,
  getUsage,
  hasReachedDailyLimit,
} from "@/lib/usage";
import { usePro } from "@/lib/billing/ProProvider";
import { cn, downloadPDF, formatFileSize, getFriendlyPdfError, loadPdfFile } from "@/lib/utils";
import type { PdfPageItem, UploadedPdfFile } from "@/types/pdf";

function SortableMergePage({
  item,
  position,
  canMoveUp,
  canMoveDown,
  onRotate,
  onMove,
  sourceLabel,
}: {
  item: PdfPageItem;
  position: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onRotate: (pageId: string, delta: number) => void;
  onMove: (pageId: string, direction: -1 | 1) => void;
  sourceLabel?: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  const label = sourceLabel ? `#${position} · ${sourceLabel}` : `Position ${position}`;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? "opacity-50" : undefined}
    >
      <PageThumbnail
        pdfBytes={item.sourceBytes}
        pageIndex={item.sourcePageIndex}
        rotation={item.rotation}
        badge={item.rotation ? `${item.rotation}°` : undefined}
        label={label}
        className="touch-none"
      >
        <button
          type="button"
          className="secondary-button min-h-10 px-3"
          aria-label={`Drag page ${position}`}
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
          onClick={() => onMove(item.id, -1)}
        >
          <MoveUp className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="secondary-button min-h-10 w-10 px-2"
          aria-label={`Move page ${position} down`}
          title="Move page down"
          disabled={!canMoveDown}
          onClick={() => onMove(item.id, 1)}
        >
          <MoveDown className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="secondary-button min-h-10 px-3"
          onClick={() => onRotate(item.id, -90)}
          aria-label={`Rotate page ${position} left`}
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="secondary-button min-h-10 px-3"
          onClick={() => onRotate(item.id, 90)}
          aria-label={`Rotate page ${position} right`}
        >
          <RotateCw className="h-4 w-4" />
        </button>
      </PageThumbnail>
    </div>
  );
}

function getContiguousGroups(items: PdfPageItem[]) {
  return items.reduce<
    Array<{ sourceFileId: string; sourceFileName: string; sourceBaseName: string; items: PdfPageItem[] }>
  >((groups, item) => {
    const currentGroup = groups.at(-1);
    if (!currentGroup || currentGroup.sourceFileId !== item.sourceFileId) {
      groups.push({
        sourceFileId: item.sourceFileId,
        sourceFileName: item.sourceFileName,
        sourceBaseName: item.sourceBaseName,
        items: [item],
      });
    } else {
      currentGroup.items.push(item);
    }
    return groups;
  }, []);
}

export function MergeWorkspace() {
  const { isPro } = usePro();
  const addMoreInputRef = useRef<HTMLInputElement | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [files, setFiles] = useState<UploadedPdfFile[]>([]);
  const [pageItems, setPageItems] = useState<PdfPageItem[]>([]);
  const [expandedFileIds, setExpandedFileIds] = useState<Set<string>>(new Set());
  const [reorderView, setReorderView] = useState<"all-pages" | "by-file">("by-file");
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [showUsageModal, setShowUsageModal] = useState(false);

  const toggleExpanded = (fileId: string) => {
    setExpandedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergeStats, setMergeStats] = useState<{
    beforeSize: number;
    afterSize: number;
    pageCount: number;
    processingTimeMs: number;
    reductionPercent: number | null;
  } | null>(null);

  const groups = useMemo(() => getContiguousGroups(pageItems), [pageItems]);
  const activePage = activePageId ? pageItems.find((item) => item.id === activePageId) ?? null : null;

  const ingestFiles = async (incomingFiles: File[]) => {
    const tooLarge = !isPro && incomingFiles.find((file) => file.size > FREE_MAX_FILE_SIZE_BYTES);
    if (tooLarge) {
      setError(`${tooLarge.name} exceeds the 10 MB free limit. Upgrade to Pro for files up to 100 MB.`);
      return;
    }
    try {
      const loaded = await Promise.all(
        incomingFiles.map(async (file) => {
          const data = await loadPdfFile(file);
          return {
            ...data,
          } satisfies UploadedPdfFile;
        }),
      );

      setFiles((current) => [...current, ...loaded]);
      setPageItems((current) => [...current, ...createPageItemsFromDocuments(loaded)]);
      setMergeStats(null);
      setError(null);
    } catch (err) {
      setError(getFriendlyPdfError(err));
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActivePageId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActivePageId(null);
    if (!over || active.id === over.id) {
      return;
    }

    setPageItems((current) => {
      const oldIndex = current.findIndex((item) => item.id === active.id);
      const newIndex = current.findIndex((item) => item.id === over.id);
      return arrayMove(current, oldIndex, newIndex);
    });
  };

  const handleMovePage = (pageId: string, direction: -1 | 1) => {
    setPageItems((current) => {
      const oldIndex = current.findIndex((item) => item.id === pageId);
      const newIndex = oldIndex + direction;
      if (oldIndex < 0 || newIndex < 0 || newIndex >= current.length) return current;
      return arrayMove(current, oldIndex, newIndex);
    });
  };

  const handleMerge = async () => {
    if (!isPro && hasReachedDailyLimit()) {
      setShowUsageModal(true);
      return;
    }
    setProcessing(true);
    setError(null);
    setMergeStats(null);
    try {
      const beforeSize = files.reduce((sum, f) => sum + f.size, 0);
      const pageCount = pageItems.length;
      const startMs = performance.now();

      const merged = await mergeEditedPages(pageItems);
      const afterSize = merged.byteLength;
      const reductionPercent =
        afterSize < beforeSize ? Math.round(((beforeSize - afterSize) / beforeSize) * 100) : null;

      setMergeStats({
        beforeSize,
        afterSize,
        pageCount,
        processingTimeMs: performance.now() - startMs,
        reductionPercent,
      });
      downloadPDF(merged, "merged.pdf");
    } catch (err) {
      setError(getFriendlyPdfError(err));
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="page-wrap animate-fadeIn space-y-8">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <h1 className="text-3xl font-bold">Merge PDF Files</h1>
          <p className="max-w-2xl text-gray-600 dark:text-slate-300">
            Upload multiple PDFs, then rotate and reorder pages before downloading a single combined file. You can reorder when merging as well—drag pages into the order you want.
          </p>
          <p className="text-sm text-gray-500 dark:text-slate-400">
            All in one: merge, reorder, and rotate pages in one place.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <input
            ref={addMoreInputRef}
            type="file"
            accept="application/pdf"
            multiple
            className="hidden"
            onChange={(event) => {
              const inputFiles = Array.from(event.target.files ?? []);
              if (inputFiles.length) {
                void ingestFiles(inputFiles);
              }
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="secondary-button gap-2"
            onClick={() => addMoreInputRef.current?.click()}
          >
            <Plus className="h-4 w-4" />
            Add files
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={pageItems.length < 2 || processing}
            onClick={() => void handleMerge()}
          >
            Merge PDFs
          </button>
        </div>
      </section>

      {!files.length ? <FileDropzone multiple onFilesSelected={ingestFiles} showProBatchHint /> : null}

      {error ? (
        <div role="alert" aria-live="assertive" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      ) : null}

      {files.length > 0 &&
      !isPro && files.some((f) => f.size > FREE_MAX_FILE_SIZE_BYTES) ? (
        <FileSizeLimitBanner
          fileSizeMB={
            Math.max(...files.map((f) => f.size)) / (1024 * 1024)
          }
        />
      ) : null}

      {files.length > 0 ? (
        <section className="space-y-4">
          <div className="glass-panel flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-gray-600 dark:text-slate-300">Reorder view:</span>
              <div className="flex rounded-lg border border-border bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800">
                <button
                  type="button"
                  onClick={() => setReorderView("all-pages")}
                  className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    reorderView === "all-pages"
                      ? "bg-white text-primary shadow dark:bg-gray-700 dark:text-primary"
                      : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                  }`}
                  title="See all pages in one list — drag any page to any position"
                >
                  <LayoutGrid className="h-4 w-4" />
                  All pages
                </button>
                <button
                  type="button"
                  onClick={() => setReorderView("by-file")}
                  className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    reorderView === "by-file"
                      ? "bg-white text-primary shadow dark:bg-gray-700 dark:text-primary"
                      : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                  }`}
                  title="Group pages by source file"
                >
                  <List className="h-4 w-4" />
                  By file
                </button>
              </div>
            </div>
            <p className="text-sm text-gray-500 dark:text-slate-400">
              {reorderView === "all-pages"
                ? "All pages visible — drag freely to any position."
                : "Expand a file to see and reorder its pages."}
            </p>
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={pageItems.map((item) => item.id)}
              strategy={rectSortingStrategy}
            >
              {reorderView === "all-pages" ? (
                <div className="space-y-4">
                  <p className="text-sm text-gray-600 dark:text-slate-300">
                    {pageItems.length} page{pageItems.length !== 1 ? "s" : ""} in merge order. Drag pages or use their move controls.
                  </p>
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {pageItems.map((item, index) => (
                      <SortableMergePage
                        key={item.id}
                        item={item}
                        position={index + 1}
                        canMoveUp={index > 0}
                        canMoveDown={index < pageItems.length - 1}
                        onMove={handleMovePage}
                        onRotate={(pageId, delta) => {
                          setPageItems((current) => updatePageItemRotation(current, pageId, delta));
                        }}
                        sourceLabel={item.sourceBaseName}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {groups.map((group) => {
                  const isExpanded = expandedFileIds.has(group.sourceFileId);
                  return (
                    <section
                      key={group.sourceFileId}
                      className={cn("space-y-4", isExpanded && "col-span-full")}
                    >
                      {isExpanded ? (
                        <>
                          <div className="glass-panel flex flex-wrap items-center justify-between gap-3 p-4">
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                <FileText className="h-5 w-5" />
                              </div>
                              <div>
                                <h3 className="font-semibold">{group.sourceFileName}</h3>
                                <p className="text-sm text-gray-600 dark:text-slate-300">
                                  {group.items.length} pages in the current merge sequence
                                </p>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-3">
                              <span className="secondary-button pointer-events-none px-4">
                                {formatFileSize(files.find((file) => file.id === group.sourceFileId)?.size ?? 0)}
                              </span>
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() => toggleExpanded(group.sourceFileId)}
                              >
                                Collapse
                              </button>
                              <button
                                type="button"
                                className="secondary-button gap-2 text-danger hover:border-danger hover:text-danger"
                                onClick={() => {
                                  const nextFiles = files.filter((file) => file.id !== group.sourceFileId);
                                  setFiles(nextFiles);
                                  setPageItems((current) =>
                                    current.filter((item) => item.sourceFileId !== group.sourceFileId),
                                  );
                                  setExpandedFileIds((prev) => {
                                    const next = new Set(prev);
                                    next.delete(group.sourceFileId);
                                    return next;
                                  });
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                                Remove file
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 2xl:grid-cols-3">
                            {group.items.map((item) => {
                              const index = pageItems.findIndex((page) => page.id === item.id);
                              return (
                                <SortableMergePage
                                  key={item.id}
                                  item={item}
                                  position={index + 1}
                                  canMoveUp={index > 0}
                                  canMoveDown={index < pageItems.length - 1}
                                  onMove={handleMovePage}
                                  onRotate={(pageId, delta) => {
                                    setPageItems((current) => updatePageItemRotation(current, pageId, delta));
                                  }}
                                />
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleExpanded(group.sourceFileId)}
                          className="glass-panel flex h-full w-full cursor-pointer flex-col justify-between gap-3 p-4 text-left transition-shadow hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                          title="Expand to see pages"
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                              <FileText className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                                {group.sourceFileName}
                              </div>
                              <div className="text-xs text-gray-600 dark:text-slate-300">
                                {group.items.length} {group.items.length === 1 ? "page" : "pages"} in this file
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                            <span>
                              {formatFileSize(
                                files.find((file) => file.id === group.sourceFileId)?.size ?? 0,
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-[11px] font-medium text-blue-800 dark:text-blue-200">
                              <ChevronDown className="h-3 w-3" />
                              Expand pages
                            </span>
                          </div>
                        </button>
                      )}
                    </section>
                  );
                })}
                </div>
              )}
            </SortableContext>
            <DragOverlay>
              {activePage ? (
                <PageThumbnail
                  pdfBytes={activePage.sourceBytes}
                  pageIndex={activePage.sourcePageIndex}
                  rotation={activePage.rotation}
                  badge={activePage.rotation ? `${activePage.rotation}°` : undefined}
                  className="shadow-md"
                />
              ) : null}
            </DragOverlay>
          </DndContext>

          <FileDropzone
            multiple
            onFilesSelected={ingestFiles}
            helperText="Add more PDFs to keep expanding your merge canvas."
            showProBatchHint
          />
        </section>
      ) : null}

      {files.length > 0 ? (
        <div className="sticky bottom-0 z-10 mt-6 border-t border-border bg-background/95 py-3 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-600 dark:text-slate-300">
              Ready to merge{" "}
              <span className="font-semibold">
                {pageItems.length} page{pageItems.length !== 1 ? "s" : ""}
              </span>
              .
            </p>
            <button
              type="button"
              className="primary-button"
              disabled={pageItems.length < 2 || processing}
              onClick={() => void handleMerge()}
            >
              Merge PDFs
            </button>
          </div>
        </div>
      ) : null}

      {mergeStats ? (
        <ProcessingResultStats
          beforeSize={mergeStats.beforeSize}
          afterSize={mergeStats.afterSize}
          afterLabel="Merged"
          pageCount={mergeStats.pageCount}
          processingTimeMs={mergeStats.processingTimeMs}
          reductionPercent={mergeStats.reductionPercent}
        />
      ) : null}

      {processing ? <ProcessingSpinner label="Merging PDFs..." /> : null}

      {showUsageModal ? (
        <UsageLimitModal
          usedToday={getUsage().dailyCount}
          onClose={() => setShowUsageModal(false)}
        />
      ) : null}
    </div>
  );
}
