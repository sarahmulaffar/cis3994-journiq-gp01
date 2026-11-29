import { validateTripInput } from "../utils/tripValidation.js";

export const createTrip = async (req, res) => {
  const { value, error: validationError } = validateTripInput(req.body);

  if (validationError) {
    return res.status(400).json({
      success: false,
      message: validationError,
      data: null,
    });
  }

  const email = req.user.email;

  if (!email) {
    return res.status(400).json({
      success: false,
      message: "An email address is required to create a trip.",
      data: null,
    });
  }

  const userMetadata = req.user.user_metadata ?? {};
  const fullNameFromMetadata =
    typeof userMetadata.full_name === "string"
      ? userMetadata.full_name.trim()
      : "";
  const nameFromMetadata =
    typeof userMetadata.name === "string" ? userMetadata.name.trim() : "";
  const fullName =
    fullNameFromMetadata || nameFromMetadata || email.split("@")[0];

  try {
    const { error: userError } = await req.supabase
      .from("users")
      .upsert(
        {
          user_id: req.user.id,
          email,
          full_name: fullName,
        },
        {
          onConflict: "user_id",
          ignoreDuplicates: true,
        },
      );

    if (userError) {
      console.error("Trip creator profile error:", userError.message);
      return res.status(500).json({
        success: false,
        message: "Unable to prepare the trip creator profile.",
        data: null,
      });
    }

    const { data: trip, error: tripError } = await req.supabase
      .from("trips")
      .insert({
        title: value.title,
        destination: value.destination,
        start_date: value.startDate,
        end_date: value.endDate,
        visibility: value.visibility,
        created_by: req.user.id,
      })
      .select()
      .single();

    if (tripError) {
      console.error("Trip creation error:", tripError.message);
      return res.status(500).json({
        success: false,
        message: "Unable to create the trip.",
        data: null,
      });
    }

    const { data: membership, error: membershipError } = await req.supabase
      .from("trip_members")
      .insert({
        trip_id: trip.trip_id,
        user_id: req.user.id,
        role: "owner",
      })
      .select()
      .single();

    if (membershipError) {
      const { error: cleanupError } = await req.supabase
        .from("trips")
        .delete()
        .eq("trip_id", trip.trip_id);

      console.error("Trip owner membership error:", membershipError.message);
      if (cleanupError) {
        console.error("Trip cleanup error:", cleanupError.message);
      }

      return res.status(500).json({
        success: false,
        message: "Unable to finish creating the trip.",
        data: null,
      });
    }

    return res.status(201).json({
      success: true,
      message: "Trip created successfully.",
      data: {
        trip,
        membership,
      },
    });
  } catch (error) {
    console.error("Unexpected trip creation error:", error.message);
    return res.status(500).json({
      success: false,
      message: "An unexpected error occurred while creating the trip.",
      data: null,
    });
  }
};
