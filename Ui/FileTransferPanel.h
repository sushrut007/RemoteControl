#pragma once

#include "Utils/AppSettings.h"

#include <QElapsedTimer>
#include <QHash>
#include <QWidget>

class QCheckBox;
class QFileSystemWatcher;
class QLabel;
class QLineEdit;
class QListWidget;
class QListWidgetItem;
class QProgressBar;
class QPushButton;
class QVBoxLayout;

class FileTransferPanel : public QWidget
{
    Q_OBJECT

public:
    explicit FileTransferPanel(QWidget *parent = nullptr);

    void addTransfer(uint32_t id, const QString &fileName, quint64 totalBytes, bool outgoing);
    void setTransferPath(uint32_t id, const QString &localPath);
    void updateProgress(uint32_t id, quint64 sent, quint64 total);
    void finishTransfer(uint32_t id, bool success, const QString &message);

signals:
    void cancelRequested(uint32_t transferId);
    void sendFileRequested();

private slots:
    void onChooseFolder();
    void onOpenFolder();
    void refreshWatchedFolder();
    void onClearHistory();

private:
    struct RowWidgets
    {
        QListWidgetItem *item = nullptr;
        QWidget *row = nullptr;
        QLabel *nameLabel = nullptr;
        QProgressBar *bar = nullptr;
        QLabel *statusLabel = nullptr;
        QPushButton *cancelBtn = nullptr;
        QElapsedTimer timer;
        QString fileName;
        QString localPath;
        QString lastSpeedText;
        quint64 totalBytes = 0;
        quint64 lastTransferred = 0;
        bool outgoing = false;
    };

    RowWidgets *ensureRow(uint32_t id);
    void setupWatcher();
    void loadHistoryFromSettings();
    void insertHistoryRow(const TransferHistoryRecord &rec, bool prepend);
    void revealInExplorer(const QString &filePath);
    void openLocalPath(const QString &filePath);

    QVBoxLayout *m_rootLayout = nullptr;
    QLineEdit *m_folderEdit = nullptr;
    QCheckBox *m_autoSaveCheck = nullptr;
    QFileSystemWatcher *m_watcher = nullptr;
    QString m_watchedDir;

    QListWidget *m_activeList = nullptr;
    QListWidget *m_folderFilesList = nullptr;
    QLabel *m_folderFilesTitle = nullptr;
    QListWidget *m_historyList = nullptr;
    QLabel *m_historyTitle = nullptr;
    QHash<uint32_t, RowWidgets> m_rows;
    QHash<uint32_t, QString> m_pendingPaths;
};
