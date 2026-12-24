export default function NotFound() {
  return (
    <>
      <h1 tabIndex="-1">Page not found</h1>
      <p>This match does not exist. Old matches are removed after a while.</p>
      <p>
        <a href="#/" className="button main">
          See all matches
        </a>
      </p>
    </>
  );
}
