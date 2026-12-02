function scalar(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return null;
  return String(value);
}

function label(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return String(value);
  return scalar(value.title ?? value.name ?? value.label ?? value.value);
}

function firstPhoto(item) {
  return (
    scalar(item.photo_url) ??
    scalar(item.image_url) ??
    scalar(item.photo?.url) ??
    scalar(item.photos?.[0]?.url) ??
    null
  );
}

export function normalizeVintedSearchItem(item, searchName, rank) {
  const id = scalar(item?.id ?? item?.item_id);
  const url = scalar(item?.url ?? item?.item_url ?? item?.web_url);

  // Keep only actionable marketplace results with a Vinted item URL.
  if (!id || !url || !/^https:\/\/(?:www\.)?vinted\./i.test(url)) return null;

  const seller = item?.seller ?? item?.user ?? {};
  const price =
    scalar(item?.price?.amount) ??
    scalar(item?.price?.numeric_amount) ??
    scalar(item?.price) ??
    null;

  return {
    id,
    title: scalar(item?.title) ?? 'Untitled listing',
    price,
    currency:
      scalar(item?.currency) ??
      scalar(item?.price?.currency) ??
      scalar(item?.price?.currency_code) ??
      null,
    brand: scalar(item?.brand ?? item?.brand_title),
    size: scalar(item?.size ?? item?.size_title),
    condition: scalar(item?.condition ?? item?.condition_title ?? item?.status_title ?? item?.status),
    // Preserve authoritative marketplace metadata when the search provider exposes it.
    // These fields are optional and do not trigger an additional request.
    sourcePlatform: label(
      item?.platform ??
      item?.platform_title ??
      item?.video_game_platform ??
      item?.video_game_platform_title
    ),
    sourceCategory: label(
      item?.category ??
      item?.category_title ??
      item?.catalog ??
      item?.catalog_title
    ),
    photoUrl: firstPhoto(item),
    url,
    seller: {
      username: scalar(seller?.username ?? seller?.login),
      rating: scalar(seller?.rating ?? seller?.feedback_reputation),
      feedbackCount: scalar(seller?.feedback_count ?? seller?.feedbackCount)
    },
    searchMatches: [searchName],
    _rank: rank
  };
}
