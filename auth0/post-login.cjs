exports.onExecutePostLogin = async (event, api) => {
  const clientId = event.client?.client_id;
  const staging = clientId === 'owUzZ4gCVbDWwoXNKPm7mmpeNSkdejwq';
  if (!staging && clientId !== 'hJYhsluI7zSN0JvevTtUODyMvInFN036') return;
  const allowed = new Set(["kusaka@cbs-f.com","ju@wayequity.co","nakai@cbs-f.com","y-tomokata@cbs-hd.club","nakahara@wayequity.co","nakahara@soramanagement.co","horie@wayequity.co","chen@wayequity.co"]);
  const email = (event.user.email || '').trim().toLowerCase();
  const isCbsEmail = /^[^@\s]+@cbs-f\.com$/.test(email);
  if (event.connection.strategy !== 'email' || event.user.email_verified !== true || !(/^[^@\s]+@wayequity\.co$/.test(email) || (!staging && (isCbsEmail || allowed.has(email))))) {
    api.access.deny('このメールアドレスではログインできません。ご案内済みのメールアドレスをご使用ください。');
  }
};
