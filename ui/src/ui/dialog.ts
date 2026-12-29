/** Opens a page over the app. The page itself gets the focus: a ring around its Back button would look like a choice. */
export function showDialog(dialog: HTMLDialogElement) {
	dialog.tabIndex = -1;
	dialog.showModal();
	dialog.focus();
}
