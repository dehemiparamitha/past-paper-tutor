import React, { useState, useEffect, useRef, useCallback } from 'react'
import type { DocumentItem, DocumentType } from '../types/api'
import {
  fetchDocuments,
  uploadDocument,
  downloadDocument,
  deleteDocument,
  retryDocumentProcessing,
} from '../services/api'
import './AdminDocuments.css'

const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB
const PAGE_SIZE = 8
const YEAR_OPTIONS = Array.from({ length: 12 }, (_, i) => (2026 - i).toString())

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatShortDate(isoString: string): string {
  try {
    const d = new Date(isoString)
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return isoString
  }
}

function formatDocType(docType: string): string {
  switch (docType) {
    case 'past_paper':
      return 'Past paper'
    case 'textbook':
      return 'Textbook'
    case 'marking_scheme':
      return 'Marking scheme'
    default:
      return docType
  }
}

function PdfFileIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M9 15h6" />
      <path d="M9 11h3" />
    </svg>
  )
}

export function AdminDocuments() {
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [totalCount, setTotalCount] = useState<number>(0)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Filters & pagination
  const [search, setSearch] = useState<string>('')
  const [docTypeFilter, setDocTypeFilter] = useState<string>('all')
  const [currentPage, setCurrentPage] = useState<number>(1)

  // Inline Upload Form State
  const [uploadSubject, setUploadSubject] = useState<string>('Science')
  const [uploadDocType, setUploadDocType] = useState<DocumentType>('past_paper')
  const [uploadGrade, setUploadGrade] = useState<string>('11')
  const [uploadYear, setUploadYear] = useState<string>('2026')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isUploading, setIsUploading] = useState<boolean>(false)
  const [uploadProgress, setUploadProgress] = useState<number>(0)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Row menu & Delete modal state
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [docToDelete, setDocToDelete] = useState<DocumentItem | null>(null)
  const [isDeleting, setIsDeleting] = useState<boolean>(false)
  const [actionInProgressId, setActionInProgressId] = useState<string | null>(null)
  const menuContainerRef = useRef<HTMLDivElement | null>(null)

  // Close row "..." menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null)
      }
    }
    if (openMenuId) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [openMenuId])

  const loadDocuments = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await fetchDocuments({
        search: search.trim() || undefined,
        doc_type: docTypeFilter !== 'all' ? docTypeFilter : undefined,
        page: currentPage,
        limit: PAGE_SIZE,
      })
      setDocuments(res.items)
      setTotalCount(res.total)
    } catch (err: any) {
      setError(err?.message || 'Unable to load documents right now.')
    } finally {
      setIsLoading(false)
    }
  }, [search, docTypeFilter, currentPage])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDocuments()
    }, 220)
    return () => clearTimeout(timer)
  }, [loadDocuments])

  // Poll quietly while any visible document is still being prepared
  useEffect(() => {
    const hasPending = documents.some(
      (d) => d.processing_status === 'PROCESSING' || d.processing_status === 'UPLOADED',
    )
    if (!hasPending) return

    const interval = setInterval(() => {
      void loadDocuments()
    }, 4000)
    return () => clearInterval(interval)
  }, [documents, loadDocuments])

  const handleView = async (doc: DocumentItem) => {
    setActionInProgressId(doc.id)
    setOpenMenuId(null)
    try {
      const res = await downloadDocument(doc.id)
      window.open(res.download_url, '_blank', 'noopener,noreferrer')
    } catch (err: any) {
      setError(err?.message || 'Could not open this document.')
    } finally {
      setActionInProgressId(null)
    }
  }

  const handleRetry = async (doc: DocumentItem) => {
    setActionInProgressId(doc.id)
    setOpenMenuId(null)
    try {
      await retryDocumentProcessing(doc.id)
      setSuccessMessage(`Reprocessing started for "${doc.filename}".`)
      await loadDocuments()
    } catch (err: any) {
      setError(err?.message || 'Unable to reprocess this document.')
    } finally {
      setActionInProgressId(null)
    }
  }

  const confirmDelete = async () => {
    if (!docToDelete) return
    setIsDeleting(true)
    try {
      await deleteDocument(docToDelete.id)
      setSuccessMessage(`"${docToDelete.filename}" was deleted.`)
      setDocToDelete(null)
      await loadDocuments()
    } catch (err: any) {
      setError(err?.message || 'Failed to delete document.')
    } finally {
      setIsDeleting(false)
    }
  }

  const validateAndSelectFile = (file: File) => {
    setUploadError(null)
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setUploadError('Please choose a PDF file.')
      return
    }
    if (file.size > MAX_FILE_SIZE) {
      setUploadError(`File is larger than 20 MB (${formatFileSize(file.size)}).`)
      return
    }
    if (file.size === 0) {
      setUploadError('The selected file is empty.')
      return
    }
    setSelectedFile(file)
  }

  const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      validateAndSelectFile(e.dataTransfer.files[0])
    }
  }

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedFile) {
      setUploadError('Select a PDF file first.')
      return
    }

    setIsUploading(true)
    setUploadProgress(0)
    setUploadError(null)
    setSuccessMessage(null)

    const formData = new FormData()
    formData.append('file', selectedFile)
    formData.append('doc_type', uploadDocType)
    if (uploadGrade) formData.append('grade', uploadGrade)
    if (uploadYear) formData.append('year', uploadYear)

    try {
      await uploadDocument(formData, (percent) => {
        setUploadProgress(percent)
      })
      setSuccessMessage(`"${selectedFile.name}" uploaded successfully.`)
      setSelectedFile(null)
      setUploadProgress(0)
      if (fileInputRef.current) fileInputRef.current.value = ''
      setCurrentPage(1)
      await loadDocuments()
    } catch (err: any) {
      setUploadError(err?.message || 'Upload failed. Please try again.')
    } finally {
      setIsUploading(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const startIndex = totalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1
  const endIndex = Math.min(currentPage * PAGE_SIZE, totalCount)

  return (
    <div className="admin-docs-page">
      {/* Top Bar */}
      <div className="admin-topbar">
        <span className="admin-topbar-label">Administration</span>
        <span className="admin-workspace-pill">Admin workspace</span>
      </div>

      {/* Page Heading */}
      <div className="admin-page-heading">
        <h1>Documents</h1>
        <p>Upload and manage GCE O/L Science learning materials.</p>
      </div>

      {/* Global Alerts */}
      {successMessage && (
        <div className="admin-alert success" role="status">
          <span>✓ {successMessage}</span>
          <button
            type="button"
            className="admin-alert-close"
            onClick={() => setSuccessMessage(null)}
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </div>
      )}
      {error && (
        <div className="admin-alert error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="admin-alert-close"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
          >
            ✕
          </button>
        </div>
      )}

      {/* Two-Column Main Layout */}
      <div className="admin-two-col">
        {/* Left Card: Upload Document */}
        <section className="admin-card admin-upload-card" aria-label="Upload document">
          <div className="admin-card-header">
            <h2>Upload document</h2>
            <p>Choose the details, then add your PDF.</p>
          </div>

          <form className="admin-upload-form" onSubmit={handleUploadSubmit}>
            <div className="admin-field">
              <label htmlFor="admin-subject">Subject</label>
              <select
                id="admin-subject"
                className="admin-input"
                value={uploadSubject}
                onChange={(e) => setUploadSubject(e.target.value)}
                disabled={isUploading}
              >
                <option value="Science">Science</option>
              </select>
            </div>

            <div className="admin-field">
              <label htmlFor="admin-doc-type">Document type</label>
              <select
                id="admin-doc-type"
                className="admin-input"
                value={uploadDocType}
                onChange={(e) => setUploadDocType(e.target.value as DocumentType)}
                disabled={isUploading}
              >
                <option value="past_paper">Past paper</option>
                <option value="textbook">Textbook</option>
                <option value="marking_scheme">Marking scheme</option>
              </select>
            </div>

            <div className="admin-field-row">
              <div className="admin-field">
                <label htmlFor="admin-grade">Grade</label>
                <select
                  id="admin-grade"
                  className="admin-input"
                  value={uploadGrade}
                  onChange={(e) => setUploadGrade(e.target.value)}
                  disabled={isUploading}
                >
                  <option value="11">Grade 11</option>
                  <option value="10">Grade 10</option>
                </select>
              </div>

              <div className="admin-field">
                <label htmlFor="admin-year">Year</label>
                <select
                  id="admin-year"
                  className="admin-input"
                  value={uploadYear}
                  onChange={(e) => setUploadYear(e.target.value)}
                  disabled={isUploading}
                >
                  {YEAR_OPTIONS.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="admin-field">
              <label>Document file</label>
              <div
                className={`admin-dropzone ${isDragging ? 'dragging' : ''} ${selectedFile ? 'has-file' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleFileDrop}
                onClick={() => !isUploading && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
                    e.preventDefault()
                    fileInputRef.current?.click()
                  }
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      validateAndSelectFile(e.target.files[0])
                    }
                  }}
                />

                {!selectedFile ? (
                  <>
                    <div className="admin-dropzone-icon">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="17 8 12 3 7 8" />
                        <line x1="12" y1="3" x2="12" y2="15" />
                      </svg>
                    </div>
                    <p className="admin-dropzone-title">
                      <span className="admin-dropzone-accent">Choose a PDF</span> or drag it here
                    </p>
                    <p className="admin-dropzone-hint">PDF files only</p>
                  </>
                ) : (
                  <div className="admin-selected-file" onClick={(e) => e.stopPropagation()}>
                    <div className="admin-selected-file-info">
                      <span className="admin-selected-file-name">{selectedFile.name}</span>
                      <span className="admin-selected-file-size">{formatFileSize(selectedFile.size)}</span>
                    </div>
                    {!isUploading && (
                      <button
                        type="button"
                        className="admin-remove-file-btn"
                        onClick={() => {
                          setSelectedFile(null)
                          setUploadError(null)
                          if (fileInputRef.current) fileInputRef.current.value = ''
                        }}
                        aria-label="Remove selected file"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {isUploading && (
              <div className="admin-progress">
                <div className="admin-progress-row">
                  <span>Uploading...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="admin-progress-track">
                  <div className="admin-progress-fill" style={{ width: `${uploadProgress}%` }} />
                </div>
              </div>
            )}

            {uploadError && (
              <div className="admin-inline-error" role="alert">
                {uploadError}
              </div>
            )}

            <button
              type="submit"
              className="admin-upload-submit"
              disabled={!selectedFile || isUploading}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span>{isUploading ? 'Uploading...' : 'Upload document'}</span>
            </button>

            {!selectedFile && (
              <p className="admin-upload-footnote">Select a PDF to enable upload.</p>
            )}
          </form>
        </section>

        {/* Right Card: Uploaded Documents */}
        <section className="admin-card admin-list-card" aria-label="Uploaded documents">
          <div className="admin-list-header">
            <div className="admin-list-title-row">
              <h2>Uploaded documents</h2>
              <span className="admin-count-pill">{totalCount}</span>
            </div>

            <div className="admin-list-controls">
              <div className="admin-search-box">
                <svg className="admin-search-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  className="admin-search-field"
                  placeholder="Search documents..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setCurrentPage(1)
                  }}
                />
              </div>

              <select
                className="admin-type-filter"
                value={docTypeFilter}
                onChange={(e) => {
                  setDocTypeFilter(e.target.value)
                  setCurrentPage(1)
                }}
                aria-label="Filter by document type"
              >
                <option value="all">All types</option>
                <option value="past_paper">Past paper</option>
                <option value="textbook">Textbook</option>
                <option value="marking_scheme">Marking scheme</option>
              </select>
            </div>
          </div>

          <div className="admin-list-subhead">
            <span>DOCUMENT</span>
            <span>Newest first</span>
          </div>

          <div className="admin-doc-rows" ref={menuContainerRef}>
            {isLoading && documents.length === 0 ? (
              <div className="admin-empty-list">
                <div className="auth-spinner" style={{ width: 24, height: 24 }} />
                <span>Loading documents...</span>
              </div>
            ) : documents.length === 0 ? (
              <div className="admin-empty-list">
                <PdfFileIcon />
                <span className="admin-empty-title">No documents yet</span>
                <p>
                  {search || docTypeFilter !== 'all'
                    ? 'Try clearing your search or changing the type filter.'
                    : 'Upload your first PDF using the form on the left.'}
                </p>
              </div>
            ) : (
              documents.map((doc) => {
                const isBusy = actionInProgressId === doc.id
                const metaParts = [
                  formatDocType(doc.doc_type),
                  doc.grade ? `Grade ${doc.grade}` : null,
                  doc.year ? doc.year.toString() : null,
                ].filter(Boolean)

                const subMetaParts = [
                  doc.total_pages ? `${doc.total_pages} pages` : null,
                  `Uploaded ${formatShortDate(doc.uploaded_at)}`,
                ].filter(Boolean)

                const status = doc.processing_status
                const isReady = status === 'COMPLETED'
                const isFailed = status === 'FAILED'

                return (
                  <div key={doc.id} className="admin-doc-row">
                    <div className="admin-doc-left">
                      <div className="admin-pdf-badge">
                        <PdfFileIcon />
                      </div>
                      <div className="admin-doc-meta">
                        <div className="admin-doc-name" title={doc.filename}>
                          {doc.filename}
                        </div>
                        <div className="admin-doc-line">{metaParts.join(' · ')}</div>
                        <div className="admin-doc-subline">{subMetaParts.join(' · ')}</div>
                      </div>
                    </div>

                    <div className="admin-doc-actions">
                      {isReady ? (
                        <span className="admin-status-pill ready">✓ Ready</span>
                      ) : isFailed ? (
                        <span
                          className="admin-status-pill failed"
                          title={doc.processing_error || 'Processing failed'}
                        >
                          Failed
                        </span>
                      ) : (
                        <span className="admin-status-pill processing">Processing</span>
                      )}

                      <button
                        type="button"
                        className="admin-view-btn"
                        onClick={() => void handleView(doc)}
                        disabled={isBusy}
                      >
                        View
                      </button>

                      <div className="admin-more-wrap">
                        <button
                          type="button"
                          className="admin-more-btn"
                          onClick={() => setOpenMenuId(openMenuId === doc.id ? null : doc.id)}
                          aria-label={`More actions for ${doc.filename}`}
                          disabled={isBusy}
                        >
                          ···
                        </button>

                        {openMenuId === doc.id && (
                          <div className="admin-more-menu" role="menu">
                            <button
                              type="button"
                              className="admin-more-item"
                              role="menuitem"
                              onClick={() => void handleView(doc)}
                            >
                              Download PDF
                            </button>
                            {isFailed && (
                              <button
                                type="button"
                                className="admin-more-item"
                                role="menuitem"
                                onClick={() => void handleRetry(doc)}
                              >
                                Retry processing
                              </button>
                            )}
                            <button
                              type="button"
                              className="admin-more-item danger"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null)
                                setDocToDelete(doc)
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <div className="admin-list-footer">
            <span className="admin-showing-text">
              {totalCount === 0
                ? 'Showing 0 documents'
                : `Showing ${startIndex}–${endIndex} of ${totalCount} document${totalCount === 1 ? '' : 's'}`}
            </span>

            <div className="admin-pager">
              <button
                type="button"
                className="admin-pager-btn"
                disabled={currentPage <= 1 || isLoading}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <span className="admin-pager-info">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                className="admin-pager-btn"
                disabled={currentPage >= totalPages || isLoading}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Delete Confirmation Modal */}
      {docToDelete && (
        <div className="modal-overlay" onClick={() => !isDeleting && setDocToDelete(null)}>
          <div className="modal-dialog" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Delete document?</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => !isDeleting && setDocToDelete(null)}
                disabled={isDeleting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: 'var(--app-text-main)' }}>
                Are you sure you want to delete <strong>{docToDelete.filename}</strong>? This action cannot be undone.
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="admin-pager-btn"
                onClick={() => setDocToDelete(null)}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-delete-confirm-btn"
                onClick={() => void confirmDelete()}
                disabled={isDeleting}
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
