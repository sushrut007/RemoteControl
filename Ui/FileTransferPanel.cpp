#include "FileTransferPanel.h"

#include <QCheckBox>
#include <QColor>
#include <QDateTime>
#include <QDesktopServices>
#include <QDir>
#include <QFileDialog>
#include <QFileInfo>
#include <QFileSystemWatcher>
#include <QFrame>
#include <QHBoxLayout>
#include <QLabel>
#include <QLineEdit>
#include <QListWidget>
#include <QPalette>
#include <QProcess>
#include <QProgressBar>
#include <QPushButton>
#include <QUrl>
#include <QVBoxLayout>

namespace {

QString formatBytes(quint64 bytes)
{
    if (bytes >= 1024ULL * 1024ULL * 1024ULL) {
        return QStringLiteral("%1 GB").arg(double(bytes) / (1024.0 * 1024.0 * 1024.0), 0, 'f', 2);
    }
    if (bytes >= 1024ULL * 1024ULL) {
        return QStringLiteral("%1 MB").arg(double(bytes) / (1024.0 * 1024.0), 0, 'f', 1);
    }
    if (bytes >= 1024ULL) {
        return QStringLiteral("%1 KB").arg(double(bytes) / 1024.0, 0, 'f', 1);
    }
    return QStringLiteral("%1 B").arg(bytes);
}

QString formatEta(qint64 elapsedMs, quint64 sent, quint64 total)
{
    if (elapsedMs < 300 || sent == 0 || sent >= total) {
        return {};
    }
    const double rate = double(sent) / (double(elapsedMs) / 1000.0);
    if (rate <= 1.0) {
        return {};
    }
    const int etaSec = qMax(1, int((double(total - sent)) / rate));
    if (etaSec >= 60) {
        return QStringLiteral(" · ~%1m %2s").arg(etaSec / 60).arg(etaSec % 60);
    }
    return QStringLiteral(" · ~%1s").arg(etaSec);
}

} // namespace

FileTransferPanel::FileTransferPanel(QWidget *parent)
    : QWidget(parent)
{
    setObjectName(QStringLiteral("FileTransferPanel"));

    m_rootLayout = new QVBoxLayout(this);
    m_rootLayout->setContentsMargins(0, 0, 0, 0);
    m_rootLayout->setSpacing(12);

    // Watch & Receive Folder Card
    auto *folderCard = new QFrame;
    folderCard->setObjectName(QStringLiteral("SubCard"));
    auto *folderLay = new QVBoxLayout(folderCard);
    folderLay->setContentsMargins(14, 12, 14, 12);
    folderLay->setSpacing(8);

    auto *folderHeader = new QHBoxLayout;
    auto *folderTitle = new QLabel(tr("Receive & Watch Folder"));
    folderTitle->setObjectName(QStringLiteral("SectionTitle"));
    auto *sendBtn = new QPushButton(tr("Send File…"));
    sendBtn->setObjectName(QStringLiteral("PrimaryButton"));
    connect(sendBtn, &QPushButton::clicked, this, &FileTransferPanel::sendFileRequested);
    folderHeader->addWidget(folderTitle, 1);
    folderHeader->addWidget(sendBtn);
    folderLay->addLayout(folderHeader);

    auto *pathRow = new QHBoxLayout;
    pathRow->setSpacing(8);
    m_folderEdit = new QLineEdit(AppSettings::instance().fileReceiveFolder());
    m_folderEdit->setReadOnly(true);
    auto *changeBtn = new QPushButton(tr("Change Folder…"));
    changeBtn->setObjectName(QStringLiteral("SecondaryButton"));
    auto *openFolderBtn = new QPushButton(tr("Open in Explorer"));
    openFolderBtn->setObjectName(QStringLiteral("SecondaryButton"));
    connect(changeBtn, &QPushButton::clicked, this, &FileTransferPanel::onChooseFolder);
    connect(openFolderBtn, &QPushButton::clicked, this, &FileTransferPanel::onOpenFolder);
    pathRow->addWidget(m_folderEdit, 1);
    pathRow->addWidget(changeBtn);
    pathRow->addWidget(openFolderBtn);
    folderLay->addLayout(pathRow);

    m_autoSaveCheck = new QCheckBox(tr("Auto-save accepted incoming files directly to this folder"));
    m_autoSaveCheck->setChecked(AppSettings::instance().autoSaveToWatchFolder());
    connect(m_autoSaveCheck, &QCheckBox::toggled, this, [](bool checked) {
        AppSettings::instance().setAutoSaveToWatchFolder(checked);
        AppSettings::instance().sync();
    });
    folderLay->addWidget(m_autoSaveCheck);
    m_rootLayout->addWidget(folderCard);

    // Active Transfers
    auto *activeTitle = new QLabel(tr("Active Transfers"));
    activeTitle->setObjectName(QStringLiteral("SectionTitle"));
    m_activeList = new QListWidget;
    m_activeList->setMinimumHeight(96);
    m_activeList->setMaximumHeight(170);
    m_activeList->setFrameShape(QFrame::NoFrame);
    m_rootLayout->addWidget(activeTitle);
    m_rootLayout->addWidget(m_activeList);

    // Live Watched Folder Files
    auto *watchedHeader = new QHBoxLayout;
    m_folderFilesTitle = new QLabel(tr("Received Folder Watcher"));
    m_folderFilesTitle->setObjectName(QStringLiteral("SectionTitle"));
    auto *refreshWatchBtn = new QPushButton(tr("Refresh"));
    refreshWatchBtn->setObjectName(QStringLiteral("SecondaryButton"));
    connect(refreshWatchBtn, &QPushButton::clicked, this, &FileTransferPanel::refreshWatchedFolder);
    watchedHeader->addWidget(m_folderFilesTitle, 1);
    watchedHeader->addWidget(refreshWatchBtn);
    m_rootLayout->addLayout(watchedHeader);

    m_folderFilesList = new QListWidget;
    m_folderFilesList->setMinimumHeight(110);
    m_folderFilesList->setFrameShape(QFrame::NoFrame);
    connect(m_folderFilesList, &QListWidget::itemDoubleClicked, this, [this](QListWidgetItem *item) {
        if (!item) return;
        const QString path = item->data(Qt::UserRole).toString();
        if (!path.isEmpty()) {
            openLocalPath(path);
        }
    });
    m_rootLayout->addWidget(m_folderFilesList, 1);

    // Persistent Transfer History
    auto *historyHeader = new QHBoxLayout;
    m_historyTitle = new QLabel(tr("Transfer History"));
    m_historyTitle->setObjectName(QStringLiteral("SectionTitle"));
    auto *clearBtn = new QPushButton(tr("Clear History"));
    clearBtn->setObjectName(QStringLiteral("SecondaryButton"));
    connect(clearBtn, &QPushButton::clicked, this, &FileTransferPanel::onClearHistory);
    historyHeader->addWidget(m_historyTitle, 1);
    historyHeader->addWidget(clearBtn);
    m_rootLayout->addLayout(historyHeader);

    m_historyList = new QListWidget;
    m_historyList->setMinimumHeight(120);
    m_historyList->setFrameShape(QFrame::NoFrame);
    m_rootLayout->addWidget(m_historyList, 1);

    m_watcher = new QFileSystemWatcher(this);
    connect(m_watcher, &QFileSystemWatcher::directoryChanged, this, [this]() {
        refreshWatchedFolder();
    });
    setupWatcher();
    refreshWatchedFolder();
    loadHistoryFromSettings();
}

void FileTransferPanel::setupWatcher()
{
    const QString desired = AppSettings::instance().fileReceiveFolder();
    QDir().mkpath(desired);
    if (!m_watchedDir.isEmpty() && m_watcher->directories().contains(m_watchedDir)) {
        m_watcher->removePath(m_watchedDir);
    }
    m_watchedDir = desired;
    m_watcher->addPath(m_watchedDir);
    if (m_folderEdit) {
        m_folderEdit->setText(m_watchedDir);
    }
}

void FileTransferPanel::onChooseFolder()
{
    const QString dir = QFileDialog::getExistingDirectory(
        this, tr("Select Receive & Watch Folder"), AppSettings::instance().fileReceiveFolder());
    if (dir.isEmpty()) {
        return;
    }
    AppSettings::instance().setFileReceiveFolder(dir);
    AppSettings::instance().sync();
    setupWatcher();
    refreshWatchedFolder();
}

void FileTransferPanel::onOpenFolder()
{
    const QString dir = AppSettings::instance().fileReceiveFolder();
    QDir().mkpath(dir);
#ifdef _WIN32
    QProcess::startDetached(QStringLiteral("explorer.exe"), {QDir::toNativeSeparators(dir)});
#else
    QDesktopServices::openUrl(QUrl::fromLocalFile(dir));
#endif
}

void FileTransferPanel::revealInExplorer(const QString &filePath)
{
    if (filePath.isEmpty()) {
        onOpenFolder();
        return;
    }
    const QFileInfo fi(filePath);
    if (!fi.exists()) {
        onOpenFolder();
        return;
    }
#ifdef _WIN32
    QProcess::startDetached(
        QStringLiteral("explorer.exe"),
        {QStringLiteral("/select,"), QDir::toNativeSeparators(fi.absoluteFilePath())});
#else
    QDesktopServices::openUrl(QUrl::fromLocalFile(fi.absolutePath()));
#endif
}

void FileTransferPanel::openLocalPath(const QString &filePath)
{
    if (filePath.isEmpty()) return;
    QDesktopServices::openUrl(QUrl::fromLocalFile(filePath));
}

void FileTransferPanel::refreshWatchedFolder()
{
    m_folderFilesList->clear();
    const QDir dir(m_watchedDir);
    const QFileInfoList entries = dir.entryInfoList(QDir::Files | QDir::NoDotAndDotDot, QDir::Time);
    m_folderFilesTitle->setText(tr("Received Folder Watcher (%1 files)").arg(entries.size()));

    for (const QFileInfo &fi : entries) {
        auto *row = new QWidget;
        row->setObjectName(QStringLiteral("FileTransferRow"));
        auto *lay = new QHBoxLayout(row);
        lay->setContentsMargins(8, 6, 8, 6);
        lay->setSpacing(8);

        auto *infoCol = new QVBoxLayout;
        infoCol->setSpacing(2);
        auto *nameLbl = new QLabel(fi.fileName());
        nameLbl->setObjectName(QStringLiteral("FileTransferRowLabel"));
        auto *metaLbl = new QLabel(QStringLiteral("%1 · %2")
                                       .arg(formatBytes(quint64(fi.size())),
                                            fi.lastModified().toString(QStringLiteral("yyyy-MM-dd HH:mm:ss"))));
        metaLbl->setObjectName(QStringLiteral("PageSubtitle"));
        infoCol->addWidget(nameLbl);
        infoCol->addWidget(metaLbl);

        auto *openBtn = new QPushButton(tr("Open"));
        openBtn->setObjectName(QStringLiteral("SecondaryButton"));
        auto *showBtn = new QPushButton(tr("Explorer"));
        showBtn->setObjectName(QStringLiteral("SecondaryButton"));

        const QString fullPath = fi.absoluteFilePath();
        connect(openBtn, &QPushButton::clicked, this, [this, fullPath]() { openLocalPath(fullPath); });
        connect(showBtn, &QPushButton::clicked, this, [this, fullPath]() { revealInExplorer(fullPath); });

        lay->addLayout(infoCol, 1);
        lay->addWidget(openBtn);
        lay->addWidget(showBtn);

        auto *item = new QListWidgetItem(m_folderFilesList);
        item->setData(Qt::UserRole, fullPath);
        item->setSizeHint(row->sizeHint());
        m_folderFilesList->addItem(item);
        m_folderFilesList->setItemWidget(item, row);
    }
}

FileTransferPanel::RowWidgets *FileTransferPanel::ensureRow(uint32_t id)
{
    if (m_rows.contains(id)) {
        return &m_rows[id];
    }

    RowWidgets row;
    row.row = new QWidget;
    row.row->setObjectName(QStringLiteral("FileTransferRow"));
    auto *lay = new QHBoxLayout(row.row);
    lay->setContentsMargins(8, 6, 8, 6);
    lay->setSpacing(10);

    row.nameLabel = new QLabel;
    row.nameLabel->setObjectName(QStringLiteral("FileTransferRowLabel"));
    row.nameLabel->setMinimumWidth(140);
    row.bar = new QProgressBar;
    row.bar->setObjectName(QStringLiteral("FileTransferProgressBar"));
    row.bar->setRange(0, 1000);
    row.bar->setValue(0);
    row.bar->setTextVisible(true);
    row.bar->setFormat(QStringLiteral("%p%"));
    {
        QPalette barPal = row.bar->palette();
        barPal.setColor(QPalette::WindowText, QColor(QStringLiteral("#fafafa")));
        barPal.setColor(QPalette::Text, QColor(QStringLiteral("#fafafa")));
        row.bar->setPalette(barPal);
    }
    row.statusLabel = new QLabel(tr("Starting…"));
    row.statusLabel->setObjectName(QStringLiteral("FileTransferRowLabel"));
    row.cancelBtn = new QPushButton(tr("Cancel"));
    row.cancelBtn->setObjectName(QStringLiteral("DangerButton"));

    connect(row.cancelBtn, &QPushButton::clicked, this, [this, id]() { emit cancelRequested(id); });

    lay->addWidget(row.nameLabel, 2);
    lay->addWidget(row.bar, 3);
    lay->addWidget(row.statusLabel, 3);
    lay->addWidget(row.cancelBtn);

    row.item = new QListWidgetItem(m_activeList);
    row.item->setSizeHint(row.row->sizeHint());
    m_activeList->addItem(row.item);
    m_activeList->setItemWidget(row.item, row.row);

    m_rows.insert(id, row);
    return &m_rows[id];
}

void FileTransferPanel::addTransfer(uint32_t id, const QString &fileName, quint64 totalBytes, bool outgoing)
{
    RowWidgets *row = ensureRow(id);
    row->timer.start();
    row->fileName = fileName;
    row->totalBytes = totalBytes;
    row->outgoing = outgoing;
    if (m_pendingPaths.contains(id)) {
        row->localPath = m_pendingPaths.take(id);
    }
    const QString dir = outgoing ? tr("↑ Sending") : tr("↓ Receiving");
    row->nameLabel->setText(QStringLiteral("%1 · %2").arg(dir, fileName));
    row->bar->setMaximum(int(qMax<quint64>(1, totalBytes)));
    row->bar->setValue(0);
    row->statusLabel->setText(QStringLiteral("0 / %1").arg(formatBytes(totalBytes)));
}

void FileTransferPanel::setTransferPath(uint32_t id, const QString &localPath)
{
    if (m_rows.contains(id)) {
        m_rows[id].localPath = localPath;
    } else {
        m_pendingPaths.insert(id, localPath);
    }
}

void FileTransferPanel::updateProgress(uint32_t id, quint64 sent, quint64 total)
{
    RowWidgets *row = ensureRow(id);
    const quint64 t = qMax<quint64>(1, total);
    row->totalBytes = total;
    row->lastTransferred = sent;
    row->bar->setMaximum(int(t));
    row->bar->setValue(int(qMin(sent, t)));
    const int pct = int(double(sent) / double(t) * 100.0);
    row->bar->setFormat(QStringLiteral("%p%"));

    const qint64 ms = row->timer.elapsed();
    QString speedStr;
    if (ms > 0 && sent > 0) {
        const double bytesPerSec = double(sent) / (double(ms) / 1000.0);
        row->lastSpeedText = QStringLiteral("%1/s").arg(formatBytes(quint64(bytesPerSec)));
        speedStr = QStringLiteral(" · %1").arg(row->lastSpeedText);
    }
    const QString etaStr = formatEta(ms, sent, total);

    row->statusLabel->setText(QStringLiteral("%1 / %2 (%3%)%4%5")
                                  .arg(formatBytes(sent), formatBytes(total), QString::number(pct), speedStr, etaStr));
}

void FileTransferPanel::finishTransfer(uint32_t id, bool success, const QString &message)
{
    TransferHistoryRecord rec;
    rec.timestampEpochMs = QDateTime::currentMSecsSinceEpoch();
    rec.success = success;
    rec.message = message;

    if (m_rows.contains(id)) {
        RowWidgets row = m_rows.take(id);
        rec.name = row.fileName.isEmpty() ? row.nameLabel->text() : row.fileName;
        rec.outgoing = row.outgoing;
        rec.sizeBytes = row.totalBytes;
        rec.savedPath = row.localPath;
        if (!row.lastSpeedText.isEmpty()) {
            rec.speedText = row.lastSpeedText;
        } else if (row.timer.isValid() && row.timer.elapsed() > 0 && row.totalBytes > 0) {
            const double bps = double(row.totalBytes) / (double(row.timer.elapsed()) / 1000.0);
            rec.speedText = QStringLiteral("%1/s").arg(formatBytes(quint64(bps)));
        }

        if (row.item) {
            const int idx = m_activeList->row(row.item);
            m_activeList->takeItem(idx);
        }
        delete row.row;
    } else {
        rec.name = message;
    }

    AppSettings::instance().addTransferHistory(rec);
    AppSettings::instance().sync();
    insertHistoryRow(rec, true);
    refreshWatchedFolder();
}

void FileTransferPanel::loadHistoryFromSettings()
{
    m_historyList->clear();
    const QVector<TransferHistoryRecord> records = AppSettings::instance().transferHistory();
    for (const TransferHistoryRecord &rec : records) {
        insertHistoryRow(rec, false);
    }
}

void FileTransferPanel::insertHistoryRow(const TransferHistoryRecord &rec, bool prepend)
{
    auto *row = new QWidget;
    row->setObjectName(QStringLiteral("FileTransferRow"));
    auto *lay = new QHBoxLayout(row);
    lay->setContentsMargins(8, 6, 8, 6);
    lay->setSpacing(8);

    auto *infoCol = new QVBoxLayout;
    infoCol->setSpacing(2);
    const QString arrow = rec.outgoing ? QStringLiteral("↑") : QStringLiteral("↓");
    const QString statusTag = rec.success ? tr("Done") : tr("Failed");
    auto *titleLbl = new QLabel(QStringLiteral("%1 %2 · %3 (%4)").arg(arrow, rec.name, statusTag, rec.message));
    titleLbl->setObjectName(QStringLiteral("FileTransferRowLabel"));

    QStringList metaParts;
    if (rec.sizeBytes > 0) metaParts << formatBytes(rec.sizeBytes);
    if (!rec.speedText.isEmpty()) metaParts << rec.speedText;
    if (rec.timestampEpochMs > 0) {
        metaParts << QDateTime::fromMSecsSinceEpoch(rec.timestampEpochMs).toString(QStringLiteral("MM-dd HH:mm:ss"));
    }
    if (!rec.savedPath.isEmpty()) {
        metaParts << rec.savedPath;
    }
    auto *metaLbl = new QLabel(metaParts.join(QStringLiteral(" · ")));
    metaLbl->setObjectName(QStringLiteral("PageSubtitle"));
    infoCol->addWidget(titleLbl);
    infoCol->addWidget(metaLbl);

    lay->addLayout(infoCol, 1);

    if (!rec.savedPath.isEmpty() && QFileInfo::exists(rec.savedPath)) {
        auto *openBtn = new QPushButton(tr("Open"));
        openBtn->setObjectName(QStringLiteral("SecondaryButton"));
        auto *showBtn = new QPushButton(tr("Explorer"));
        showBtn->setObjectName(QStringLiteral("SecondaryButton"));
        const QString p = rec.savedPath;
        connect(openBtn, &QPushButton::clicked, this, [this, p]() { openLocalPath(p); });
        connect(showBtn, &QPushButton::clicked, this, [this, p]() { revealInExplorer(p); });
        lay->addWidget(openBtn);
        lay->addWidget(showBtn);
    }

    auto *item = new QListWidgetItem;
    item->setSizeHint(row->sizeHint());
    if (prepend) {
        m_historyList->insertItem(0, item);
    } else {
        m_historyList->addItem(item);
    }
    m_historyList->setItemWidget(item, row);

    while (m_historyList->count() > 50) {
        delete m_historyList->takeItem(m_historyList->count() - 1);
    }
}

void FileTransferPanel::onClearHistory()
{
    AppSettings::instance().clearTransferHistory();
    AppSettings::instance().sync();
    m_historyList->clear();
}
