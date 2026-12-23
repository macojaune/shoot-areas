import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm"
import { getPostHogClient } from "~/utils/posthog-server"
import { slugify } from "~/lib/utils"
import {
  getContributorProfileForUser,
  getContributorProfileByUserIdHandler,
  getContributorProfilesForUsers,
} from "~/server/contributor.server"
import { db } from "~/server/db/client"
import { getOptionalAuth } from "~/server/auth.server"
import { awardPlace, awardReview, getPointsTotal } from "~/server/points.server"
import {
  categories,
  categoriesToPlaces,
  placeFavorites,
  placeImages,
  placeReviews,
  placeReviewImages,
  places,
  type Category,
  type Place,
} from "~/server/db/schema"
import { resolveMediaPreview } from "~/server/media-preview"
import type {
  CreatePlaceInput,
  CreateSpotReviewInput,
  ListPlacesFilter,
  PlaceDetail,
  ProfileDashboard,
  PlaceListItem,
  SpotImage,
} from "~/server/places"

async function capturePublicationEvent(event: {
  distinctId: string
  event: string
  properties: Record<string, unknown>
}) {
  try {
    const posthog = getPostHogClient()
    if (!posthog) return
    posthog.capture(event)
    await posthog.flush()
  } catch {
    // The publication has committed; analytics must not turn it into a failed submission.
    console.warn("L’événement de publication PostHog n’a pas pu être envoyé.")
  }
}

async function getUniqueSlug(title: string, database: Pick<typeof db, "select">) {
  const base = slugify(title) || "spot"
  let candidate = base
  let suffix = 2

  while (true) {
    const existing = await database
      .select({ id: places.id })
      .from(places)
      .where(eq(places.slug, candidate))
      .limit(1)

    if (existing.length === 0) return candidate
    candidate = `${base}-${suffix}`
    suffix += 1
  }
}

export async function hydratePlaces(rows: Place[]): Promise<PlaceListItem[]> {
  if (rows.length === 0) return []
  const placeIds = rows.map((place) => place.id)

  const [images, reviewImageLinks, categoryLinks] = await Promise.all([
    db
      .select()
      .from(placeImages)
      .where(inArray(placeImages.placeId, placeIds))
      .orderBy(placeImages.sortOrder),
    db
      .select({ image: placeReviewImages, review: placeReviews })
      .from(placeReviewImages)
      .innerJoin(placeReviews, eq(placeReviews.id, placeReviewImages.reviewId))
      .where(and(inArray(placeReviews.placeId, placeIds), isNull(placeReviews.hiddenAt)))
      .orderBy(desc(placeReviews.createdAt), placeReviewImages.sortOrder),
    db
      .select({
        placeId: categoriesToPlaces.placeId,
        category: categories,
      })
      .from(categoriesToPlaces)
      .innerJoin(categories, eq(categories.id, categoriesToPlaces.categoryId))
      .where(inArray(categoriesToPlaces.placeId, placeIds)),
  ])

  return rows.map((place) => {
    const baseImages: SpotImage[] = images
      .filter((image) => image.placeId === place.id)
      .map((image) => ({
        ...image,
        id: `spot-${image.id}`,
        contributorId: place.createdByClerkId,
      }))
    const contributionImages: SpotImage[] = reviewImageLinks
      .filter((entry) => entry.review.placeId === place.id)
      .map(({ image, review }) => ({
        ...image,
        id: `contribution-${image.id}`,
        placeId: review.placeId,
        contributorId: review.createdByClerkId,
      }))

    return {
      ...place,
      images: [...baseImages, ...contributionImages],
      categories: categoryLinks
        .filter((link) => link.placeId === place.id)
        .map((link) => link.category),
    }
  })
}

export async function listPlacesHandler(filters: ListPlacesFilter = {}) {
  const rows = await db
    .select()
    .from(places)
    .where(isNull(places.hiddenAt))
    .orderBy(desc(places.createdAt), desc(places.id))

  const hydratedPlaces = await hydratePlaces(rows)
  const query = filters.query?.toLocaleLowerCase("fr")
  const filteredPlaces = hydratedPlaces.filter((place) => {
    const matchesCategory =
      !filters.category ||
      place.categories.some((category) => category.slug === filters.category)
    const matchesCountry = !filters.country || place.country === filters.country
    const matchesCity = !filters.city || place.city === filters.city
    const matchesQuery =
      !query ||
      [place.title, place.description, place.country, place.city, place.address]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase("fr").includes(query))

    return matchesCategory && matchesCountry && matchesCity && matchesQuery
  })

  if (filters.sort === "images") {
    return filteredPlaces.sort((left, right) => right.images.length - left.images.length)
  }

  if (filters.sort === "rating") {
    const ratingRows = await db
      .select({
        placeId: placeReviews.placeId,
        average: sql<number>`avg(${placeReviews.rating})`,
      })
      .from(placeReviews)
      .where(isNull(placeReviews.hiddenAt))
      .groupBy(placeReviews.placeId)
    const ratings = new Map(ratingRows.map((row) => [row.placeId, Number(row.average)]))
    return filteredPlaces.sort((left, right) => (ratings.get(right.id) ?? 0) - (ratings.get(left.id) ?? 0))
  }

  return filteredPlaces
}

export async function listCategoriesHandler(): Promise<Category[]> {
  return db.select().from(categories).orderBy(categories.title)
}

export async function getPlaceBySlugHandler(data: { slug: string }) {
  const rows = await db
    .select()
    .from(places)
    .where(and(eq(places.slug, data.slug), isNull(places.hiddenAt)))
    .limit(1)

  const [place] = await hydratePlaces(rows)
  if (!place) return null

  const [{ userId: viewerId }, reviews, reviewImageLinks] = await Promise.all([
    getOptionalAuth(),
    db
      .select()
      .from(placeReviews)
      .where(and(eq(placeReviews.placeId, place.id), isNull(placeReviews.hiddenAt)))
      .orderBy(desc(placeReviews.createdAt)),
    db
      .select({ image: placeReviewImages, review: placeReviews })
      .from(placeReviewImages)
      .innerJoin(placeReviews, eq(placeReviews.id, placeReviewImages.reviewId))
      .where(and(eq(placeReviews.placeId, place.id), isNull(placeReviews.hiddenAt)))
      .orderBy(placeReviewImages.sortOrder),
  ])
  const contributors = await getContributorProfilesForUsers([
    place.createdByClerkId,
    ...reviews.map((review) => review.createdByClerkId),
  ])
  const creator = contributors.get(place.createdByClerkId)

  if (!creator) throw new Error("Le profil de l'éclaireur·euse est introuvable.")

  const reviewCount = reviews.length
  const averageRating =
    reviewCount > 0
      ? reviews.reduce((total, review) => total + review.rating, 0) / reviewCount
      : null
  const [favorite] = viewerId
    ? await db
        .select({ id: placeFavorites.id })
        .from(placeFavorites)
        .where(
          sql`${placeFavorites.placeId} = ${place.id} and ${placeFavorites.createdByClerkId} = ${viewerId}`
        )
        .limit(1)
    : []

  return {
    ...place,
    creator,
    reviews: reviews.map((review) => ({
      ...review,
      contributor: contributors.get(review.createdByClerkId) ?? creator,
      images: reviewImageLinks
        .filter((entry) => entry.review.id === review.id)
        .map((entry) => entry.image),
    })),
    averageRating,
    reviewCount,
    isFavoritedByViewer: Boolean(favorite),
  } satisfies PlaceDetail
}

export async function createPlaceHandler(data: CreatePlaceInput) {
  const { isAuthenticated, userId } = await getOptionalAuth()
  if (!isAuthenticated || !userId) {
    throw new Error("Connexion requise pour ajouter un spot.")
  }

  const contributorProfile = await getContributorProfileForUser(userId)
  const cleanImages = await Promise.all(data.images
    .filter((image) => image.externalUrl)
    .map(async (image, index) => ({
      externalUrl: image.externalUrl as string,
      previewUrl: await resolveMediaPreview(image.externalUrl as string),
      creditName: image.creditName?.trim() || contributorProfile.creditName,
      creditUrl: image.creditUrl || contributorProfile.creditUrl || null,
      caption: image.caption || null,
      sortOrder: index,
    })))

  const insertedPlace = await db.transaction(async (transaction) => {
    const slug = await getUniqueSlug(data.title, transaction)
    const [place] = await transaction
      .insert(places)
      .values({
        title: data.title,
        slug,
        description: data.description,
        country: data.country,
        city: data.city,
        address: data.address || null,
        latitude: data.latitude,
        longitude: data.longitude,
        accessNotes: data.accessNotes || null,
        bestLight: data.bestLight || null,
        bestPeriod: data.bestPeriod || null,
        accessibilityLevel: data.accessibilityLevel,
        crowdLevel: data.crowdLevel,
        isPublicPlace: data.isPublicPlace,
        createdByClerkId: userId,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .returning()

    if (!place) throw new Error("Le spot n'a pas pu être créé.")

    if (cleanImages.length > 0) {
      await transaction.insert(placeImages).values(
        cleanImages.map((image) => ({
          ...image,
          placeId: place.id,
        }))
      )
    }

    if (data.categorySlugs.length > 0) {
      const selectedCategories = await transaction
        .select()
        .from(categories)
        .where(inArray(categories.slug, data.categorySlugs))

      if (selectedCategories.length > 0) {
        await transaction.insert(categoriesToPlaces).values(
          selectedCategories.map((category) => ({
            categoryId: category.id,
            placeId: place.id,
          }))
        )
      }
    }

    const pointsEarned = await awardPlace(transaction, { id: place.id, userId })
    return { ...place, pointsEarned }
  })

  await capturePublicationEvent({
    distinctId: userId,
    event: "spot_created_server",
    properties: {
      spot_slug: insertedPlace.slug,
      spot_country: data.country,
      spot_city: data.city,
      category_count: data.categorySlugs.length,
      image_count: cleanImages.length,
      has_location: data.latitude !== null,
      accessibility_level: data.accessibilityLevel,
      crowd_level: data.crowdLevel,
      is_public_place: data.isPublicPlace,
    },
  })

  return insertedPlace
}

async function requireVisiblePlace(placeId: number, database: Pick<typeof db, "select">) {
  const [place] = await database
    .select({ ownerId: places.createdByClerkId })
    .from(places)
    .where(and(eq(places.id, placeId), isNull(places.hiddenAt)))
    .limit(1)

  if (!place) throw new Error("Ce spot n'existe plus.")
  return place
}

export async function createSpotReviewHandler(data: CreateSpotReviewInput) {
  const { isAuthenticated, userId } = await getOptionalAuth()
  if (!isAuthenticated || !userId) {
    throw new Error("Connexion requise pour publier un avis.")
  }

  await requireVisiblePlace(data.placeId, db)

  const [existingReview] = await db
    .select({ id: placeReviews.id })
    .from(placeReviews)
    .where(
      sql`${placeReviews.placeId} = ${data.placeId} and ${placeReviews.createdByClerkId} = ${userId}`
    )
    .limit(1)

  if (existingReview) {
    throw new Error("Tu as déjà publié un avis pour ce spot.")
  }

  const contributorProfile = await getContributorProfileForUser(userId)
  const reviewImages = await Promise.all(
    data.images
      .filter((image) => image.externalUrl)
      .map(async (image, index) => ({
        externalUrl: image.externalUrl as string,
        previewUrl: await resolveMediaPreview(image.externalUrl as string),
        creditName: contributorProfile.creditName,
        creditUrl: contributorProfile.creditUrl || null,
        caption: image.caption || null,
        sortOrder: index,
      }))
  )

  const review = await db.transaction(async (transaction) => {
    const place = await requireVisiblePlace(data.placeId, transaction)
    const [insertedReview] = await transaction
      .insert(placeReviews)
      .values({
        placeId: data.placeId,
        createdByClerkId: userId,
        rating: data.rating,
        content: data.content,
        accessNotes: data.accessNotes || null,
        bestLight: data.bestLight || null,
        bestPeriod: data.bestPeriod || null,
        accessibilityLevel: data.accessibilityLevel,
        crowdLevel: data.crowdLevel,
        isPublicPlace: data.isPublicPlace,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .returning()

    if (!insertedReview) throw new Error("L'avis n'a pas pu être publié.")

    if (reviewImages.length > 0) {
      await transaction.insert(placeReviewImages).values(
        reviewImages.map((image) => ({ ...image, reviewId: insertedReview.id }))
      )
    }

    const pointsEarned = await awardReview(transaction, {
      id: insertedReview.id,
      userId,
      placeOwnerId: place.ownerId,
      hasPhotos: reviewImages.length > 0,
    })
    return { ...insertedReview, pointsEarned }
  })

  await capturePublicationEvent({
    distinctId: userId,
    event: "review_submitted_server",
    properties: {
      place_id: data.placeId,
      rating: data.rating,
      content_length: data.content.length,
      image_count: reviewImages.length,
      has_observation: Boolean(
        data.accessNotes ||
          data.bestLight ||
          data.bestPeriod ||
          data.accessibilityLevel ||
          data.crowdLevel ||
          data.isPublicPlace !== null
      ),
    },
  })

  return review
}

async function requireCurrentUserId() {
  const { isAuthenticated, userId } = await getOptionalAuth()
  if (!isAuthenticated || !userId) {
    throw new Error("Connexion requise pour enregistrer un spot.")
  }
  return userId
}

export async function togglePlaceFavoriteHandler(data: { placeId: number }) {
  const userId = await requireCurrentUserId()
  return db.transaction(async (transaction) => {
    await requireVisiblePlace(data.placeId, transaction)
    const [existingFavorite] = await transaction
      .select({ id: placeFavorites.id })
      .from(placeFavorites)
      .where(and(
        eq(placeFavorites.placeId, data.placeId),
        eq(placeFavorites.createdByClerkId, userId),
      ))
      .limit(1)

    if (existingFavorite) {
      await transaction.delete(placeFavorites).where(eq(placeFavorites.id, existingFavorite.id))
      return { isFavorite: false }
    }

    await transaction.insert(placeFavorites).values({
      placeId: data.placeId,
      createdByClerkId: userId,
    })
    return { isFavorite: true }
  })
}

export async function getProfileDashboardHandler(): Promise<ProfileDashboard> {
  const userId = await requireCurrentUserId()
  const [spotRows, favoriteRows, reviewCountRows, points] = await Promise.all([
    db
      .select()
      .from(places)
      .where(and(eq(places.createdByClerkId, userId), isNull(places.hiddenAt)))
      .orderBy(desc(places.createdAt)),
    db
      .select({ place: places })
      .from(placeFavorites)
      .innerJoin(places, eq(placeFavorites.placeId, places.id))
      .where(and(eq(placeFavorites.createdByClerkId, userId), isNull(places.hiddenAt)))
      .orderBy(desc(placeFavorites.createdAt)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(placeReviews)
      .innerJoin(places, eq(places.id, placeReviews.placeId))
      .where(and(
        eq(placeReviews.createdByClerkId, userId),
        isNull(placeReviews.hiddenAt),
        isNull(places.hiddenAt),
      )),
    getPointsTotal(userId),
  ])
  const [spots, favorites] = await Promise.all([
    hydratePlaces(spotRows),
    hydratePlaces(favoriteRows.map((row) => row.place)),
  ])

  return {
    spots,
    favorites,
    points,
    stats: {
      spotCount: spots.length,
      favoriteCount: favorites.length,
      reviewCount: Number(reviewCountRows[0]?.count ?? 0),
    },
  }
}

export async function getPublicContributorDashboardHandler(data: { userId: string }) {
  const [profile, spotRows] = await Promise.all([
    getContributorProfileByUserIdHandler(data.userId),
    db
      .select()
      .from(places)
      .where(and(eq(places.createdByClerkId, data.userId), isNull(places.hiddenAt)))
      .orderBy(desc(places.createdAt)),
  ])

  if (!profile) return null

  return {
    profile,
    spots: await hydratePlaces(spotRows),
  }
}

export async function seedCategoryIfMissing(category: {
  title: string
  slug: string
  description?: string
}) {
  const existing = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.slug, category.slug))
    .limit(1)

  if (existing.length > 0) return
  await db.insert(categories).values(category)
}
